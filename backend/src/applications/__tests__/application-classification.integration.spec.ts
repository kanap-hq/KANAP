// @throwaway-db-spec: commits fixtures across connections; refuses a developer's appdb
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { ApplicationsCsvService } from '../applications-csv.service';
import { ApplicationClassificationV11853480000000 } from '../../migrations/1853480000000-application-classification-v1';
import 'reflect-metadata';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { Application } from '../application.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { Location } from '../../locations/location.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ApplicationsListService } from '../services/applications-list.service';
import { catalogToMetadata, DEFAULT_CLASSIFICATION_CATALOG } from '../../it-ops-settings/classification-catalog';
import { applicationCsvConfig } from '../application-csv.config';
import { classificationSqlExpressions } from '../../it-ops-settings/classification-sql';
import { adaptFilters } from '../../ai/query/ai-filter.adapter';
import { applicationsRegistry } from '../../ai/query/registries/applications.registry';

async function main() {
  assertThrowawayDatabase('application-classification.integration.spec.ts');
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, 'application-classification.integration.spec.ts');
  const runner = dataSource.createQueryRunner(); await runner.connect(); await runner.startTransaction();
  const manager = runner.manager;
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const crud = new ApplicationsCrudService(manager.getRepository(Application), audit, null as any, settings, null as any);
  const list = new ApplicationsListService(manager.getRepository(Application));
  const tenantA = randomUUID(), tenantB = randomUUID(), userId = randomUUID();
  try {
    // Exercise the additive migration against populated historical tables as well
    // as the complete fresh database migrated by the CLI.
    await manager.query('CREATE SCHEMA classification_migration_fixture');
    await manager.query('SET LOCAL search_path TO classification_migration_fixture, public');
    await manager.query(`CREATE TABLE tenants(id uuid PRIMARY KEY,metadata jsonb);
      CREATE TABLE applications(id uuid PRIMARY KEY,tenant_id uuid,criticality text NOT NULL DEFAULT 'medium',data_class text,last_dr_test date,contains_pii boolean);
      CREATE TABLE interfaces(tenant_id uuid,criticality text NOT NULL DEFAULT 'medium',data_class text NOT NULL DEFAULT 'internal');
      CREATE TABLE connections(tenant_id uuid,criticality text NOT NULL DEFAULT 'medium',data_class text NOT NULL DEFAULT 'internal');
      CREATE TABLE application_links(id uuid,application_id uuid,tenant_id uuid,url text);
      CREATE TABLE application_data_residency(application_id uuid,tenant_id uuid,country_iso text)`);
    await manager.query(`INSERT INTO tenants VALUES ($1,$2)`,[tenantA,{it_ops:{data_classes:[{code:'private_z',label:'Private'},{code:'public_a',label:'Public'}]}}]);
    await manager.query(`INSERT INTO applications VALUES ($1,$2,'medium','private_z','2026-01-01',false)`,[randomUUID(),tenantA]);
    await new ApplicationClassificationV11853480000000().up(runner);
    const migrated=await manager.query('SELECT * FROM applications');
    assert.equal(migrated[0].criticality,'medium'); assert.equal(migrated[0].classification_review,null); assert.equal(migrated[0].classification_revision,0); assert.equal(migrated[0].data_class,'private_z'); assert.equal(migrated[0].contains_pii,false);
    assert.equal(Object.keys(migrated[0]).some((column)=>['business_mtd_minutes','legacy_criticality','business_criticality_origin'].includes(column)),false);
    const migratedTenant=await manager.query('SELECT metadata FROM tenants'); assert.deepEqual(migratedTenant[0].metadata.it_ops.data_classes.map((x:any)=>[x.code,x.rank]),[['public_a',2],['private_z',1]]);
    assert.deepEqual(Object.keys(migratedTenant[0].metadata.it_ops).filter((key)=>key.startsWith('classification_')||key==='business_mtd_presets'),[]);
    await assert.rejects(()=>new ApplicationClassificationV11853480000000().down(),/non-destructive/);
    await manager.query('SET LOCAL search_path TO public');
    const fixtureCatalog=structuredClone(DEFAULT_CLASSIFICATION_CATALOG);
    for (const id of [tenantA,tenantB]) await manager.query(`INSERT INTO tenants(id,slug,name,metadata) VALUES ($1,$2,'Classification test',$3)`,[id,`classification-${id}`,{it_ops:catalogToMetadata(fixtureCatalog)}]);
    await manager.query(`SELECT set_config('app.current_tenant',$1,true)`,[tenantA]);
    const roleId = randomUUID();
    await manager.query(`INSERT INTO roles(id,tenant_id,role_name,is_system) VALUES ($1,$2,'Classification reviewer',false)`,[roleId,tenantA]);
    await manager.query(`INSERT INTO users(id,tenant_id,email,first_name,role_id) VALUES ($1,$2,$3,'Reviewer',$4)`,[userId,tenantA,`${userId}@test.invalid`,roleId]);
    const app = await crud.create({name:'Atlas classification'},userId,{manager});
    assert.equal(app.criticality,null); assert.equal(app.data_class,null); assert.equal(app.classification_review,null);
    await assert.rejects(()=>crud.update(app.id,{criticality:'unknown_level'},userId,{manager}),/Unknown or ambiguous/);
    let updated:any = await crud.update(app.id,{criticality:'High',cyber_criticality:'critical',data_class:'restricted',recovery_wave:'vital',rpo_minutes:0,classification_justification:'Reference production service'},userId,{manager});
    assert.equal(updated.criticality,'high'); assert.equal(updated.rpo_minutes,0);
    const revision = updated.classification_revision;
    updated = await crud.reviewClassification(app.id,revision,userId,{manager});
    assert.equal(updated.classification_review_state,'reviewed');
    updated = await crud.update(app.id,{name:'Atlas renamed'},userId,{manager}); assert.equal(updated.classification_review_state,'reviewed');
    await assert.rejects(()=>crud.reviewClassification(app.id,revision-1,userId,{manager}),/changed/);
    // Saving the catalog never moves an application and never invalidates a review: rename the level,
    // change its downtime and reorder it, then check the application still points at the same code.
    const catalog = await settings.getClassificationCatalog(tenantA,{manager});
    const levels = structuredClone(catalog.businessCriticalityLevels); levels[1].label='Elevée'; levels[1].maxMtdMinutes=2000;
    const reordered=[levels[1],levels[0],levels[2],levels[3]];
    await settings.updateSettings(tenantA,{businessCriticalityLevels:reordered},{manager,userId});
    const saved=await settings.getClassificationCatalog(tenantA,{manager});
    assert.deepEqual(saved.businessCriticalityLevels.map((level)=>[level.code,level.rank,level.label]),[['high',4,'Elevée'],['business_critical',3,'Critical'],['medium',2,'Moderate'],['low',1,'Low']]);
    updated=await crud.get(app.id,{manager}); assert.equal(updated.criticality,'high'); assert.equal(updated.classification_review_state,'reviewed');
    await assert.rejects(()=>settings.updateSettings(tenantA,{businessCriticalityLevels:reordered.filter((level)=>level.code!=='high')},{manager,userId}),/still used/);
    assert.equal((await settings.getClassificationCatalog(tenantB,{manager})).businessCriticalityLevels[0].code,'business_critical');
    updated = await crud.update(app.id,{rto_minutes:60},userId,{manager}); assert.equal(updated.classification_review_state,'stale'); assert.equal(updated.classification_review_reason,'data_changed');
    const rows=await list.list({include_inactive:true,sort:'criticality:DESC',filters:JSON.stringify({cyber_criticality:{filterType:'set',values:['critical']},rto_minutes:{filterType:'number',type:'lessThanOrEqual',filter:1440}})},{manager,tenantId:tenantA});
    assert.equal(rows.total,1); assert.equal(rows.items[0].id,app.id); assert.equal(rows.items[0].classification_review_state,'stale');
    const nulls=await crud.create({name:'Unclassified'},userId,{manager});
    const sorted=await list.list({include_inactive:true,sort:'criticality:ASC'},{manager,tenantId:tenantA}); assert.equal(sorted.items.at(-1)?.id,nulls.id);
    const distinct=await list.listFilterValues({include_inactive:true,fields:'cyber_criticality,classification_review_state'},{manager,tenantId:tenantA}); assert.ok(distinct.cyber_criticality.includes(null)); assert.ok(distinct.cyber_criticality.includes('critical'));
    const expression=classificationSqlExpressions('a');
    const grouped=await manager.query(`SELECT ${expression.classification_review_state} AS state,count(*)::int AS count FROM applications a WHERE a.tenant_id=$1 GROUP BY 1`,[tenantA]); assert.equal(grouped.reduce((n:any,r:any)=>n+r.count,0),2);
    // Recovery dependencies: interfaces to applications restored in a later wave, not retired ones, tenant-scoped.
    const later=await crud.create({name:'Later wave app',recovery_wave:'normal'},userId,{manager});
    const same=await crud.create({name:'Same wave app',recovery_wave:'vital'},userId,{manager});
    await manager.query(`INSERT INTO interfaces(tenant_id,name,business_purpose,source_application_id,target_application_id,data_category,integration_route_type,interface_reference,lifecycle) VALUES
      ($1,'To later','p',$2,$3,'transactional','point_to_point','INT-901','active'),
      ($1,'Retired to later','p',$3,$2,'transactional','point_to_point','INT-902','retired'),
      ($1,'To same wave','p',$2,$4,'transactional','point_to_point','INT-903','active')`,[tenantA,app.id,later.id,same.id]);
    const deps=await list.listRecoveryDependencies(app.id,{manager,tenantId:tenantA});
    assert.deepEqual(deps.items.map((d:any)=>[d.interface_reference,d.direction,d.application_id,d.recovery_wave]),[['INT-901','source',later.id,'normal']],'only the active interface to a later wave');
    assert.equal((await list.listRecoveryDependencies(later.id,{manager,tenantId:tenantA})).items.length,0,'the later application has no earlier dependency to show');
    // Campaign summary: same filters and scope as the list, four integers, zero on an empty selection.
    const summary=await list.classificationSummary({include_inactive:true},{manager,tenantId:tenantA});
    const listed=await list.list({include_inactive:true},{manager,tenantId:tenantA});
    assert.equal(summary.total,listed.total); assert.equal(summary.reviewed+summary.stale+summary.incomplete,summary.total); assert.equal(summary.stale,1);
    // Attention points against the active catalog extremes (the business levels were reordered above: High is now the top level).
    assert.deepEqual(summary.levels,{critical:['high'],restricted_data:['restricted'],low_cyber:['low']});
    const attentionBefore=summary.attention;
    const risky=await crud.create({name:'Risky app',criticality:'high',data_class:'restricted',cyber_criticality:'low'},userId,{manager});
    const after=(await list.classificationSummary({include_inactive:true},{manager,tenantId:tenantA})).attention;
    assert.deepEqual([after.critical_without_recent_test-attentionBefore.critical_without_recent_test,after.critical_without_wave-attentionBefore.critical_without_wave,after.restricted_data_low_cyber-attentionBefore.restricted_data_low_cyber],[1,1,1]);
    await crud.update(risky.id,{recovery_wave:'vital',last_dr_test:new Date().toISOString().slice(0,10) as any,cyber_criticality:'high'},userId,{manager});
    const settled=(await list.classificationSummary({include_inactive:true},{manager,tenantId:tenantA})).attention;
    assert.deepEqual(settled,attentionBefore,'a recent test, a wave and a higher cyber level clear the three points');
    await manager.query(`INSERT INTO application_data_residency(tenant_id,application_id,country_iso) VALUES ($1,$2,'BE')`,[tenantA,later.id]);
    const residencyFilter=JSON.stringify({data_residency:{filterType:'text',type:'contains',filter:'BE'}});
    assert.equal((await list.classificationSummary({include_inactive:true,filters:residencyFilter},{manager,tenantId:tenantA})).total,(await list.list({include_inactive:true,filters:residencyFilter},{manager,tenantId:tenantA})).total,'residency filter parity');
    assert.equal((await list.listIds({include_inactive:true,filters:residencyFilter},{manager,tenantId:tenantA})).total,1,'ids export honours the same filters as the grid');
    const supplierId=randomUUID(); await manager.query(`INSERT INTO suppliers(id,tenant_id,name) VALUES ($1,$2,'Acme supplier')`,[supplierId,tenantA]);
    await crud.update(same.id,{supplier_id:supplierId},userId,{manager});
    const supplierFilter=JSON.stringify({supplier_name:{filterType:'text',type:'contains',filter:'Acme'}});
    assert.equal((await list.classificationSummary({include_inactive:true,filters:supplierFilter},{manager,tenantId:tenantA})).total,(await list.list({include_inactive:true,filters:supplierFilter},{manager,tenantId:tenantA})).total,'supplier filter parity');
    const empty=await list.classificationSummary({filters:JSON.stringify({name:{filterType:'text',type:'equals',filter:'nobody'}})},{manager,tenantId:tenantA}); assert.deepEqual([empty.total,empty.reviewed,empty.stale,empty.incomplete,empty.attention],[0,0,0,0,{critical_without_recent_test:0,critical_without_wave:0,restricted_data_low_cyber:0}]);
    const copied=await crud.copyApplication(app.id,'Copy',userId,{manager}); assert.equal(copied.criticality,'high'); assert.equal(copied.classification_review,null); assert.equal(copied.last_dr_test,null);
    const context:any={manager,tenantId:tenantA,params:{dryRun:true,operation:'upsert'},itOpsSettings:await settings.getSettings(tenantA,{manager})};
    // The clearing rule (D21): `-` clears, `__CLEAR__` reads as `-`, a blank cell keeps; a yes or no that cannot be empty refuses `-`.
    const csvRows:any[]=[{rowNumber:2,raw:{criticality:'-',cyber_criticality:'',recovery_wave:'__CLEAR__'},parsed:{},existingEntity:updated,errors:[]}];
    await applicationCsvConfig.afterValidate!(csvRows,context); assert.deepEqual(csvRows[0].errors,[]); assert.equal(csvRows[0].parsed.criticality,null); assert.equal(csvRows[0].parsed.recovery_wave,null); assert.equal(csvRows[0].parsed.cyber_criticality,undefined);
    const piiRows:any[]=[{rowNumber:2,raw:{contains_pii:'-'},parsed:{},existingEntity:updated,errors:[]}];
    await applicationCsvConfig.afterValidate!(piiRows,context); assert.deepEqual(piiRows[0].errors.map((e:any)=>[e.column,e.code]),[['contains_pii','CSV_VALUE_CANNOT_BE_CLEARED']]);
    const byNameRows:any[]=[{rowNumber:3,raw:{criticality:'Elevée'},parsed:{},existingEntity:updated,errors:[]}]; await applicationCsvConfig.afterValidate!(byNameRows,context); assert.deepEqual(byNameRows[0].errors,[]); assert.equal(byNameRows[0].parsed.criticality,'high');
    const badRows:any[]=[{rowNumber:4,raw:{criticality:'no_such_level'},parsed:{},existingEntity:updated,errors:[]}]; await applicationCsvConfig.afterValidate!(badRows,context); assert.match(badRows[0].errors[0].message,/Unknown or ambiguous/);
    const resolver = new CsvResolverService();
    const csv = new ApplicationsCsvService(manager.getRepository(Application), null as any, null as any, new CsvExportService(resolver), new CsvImportService(resolver,new CsvJsonValidators()),resolver,audit,list,settings);
    await manager.query(`INSERT INTO application_data_residency(tenant_id,application_id,country_iso) VALUES ($1,$2,'FR')`,[tenantA,app.id]);
    const residencyRevision = Number((await manager.getRepository(Application).findOneByOrFail({id:app.id})).classification_revision);
    await crud.reviewClassification(app.id,residencyRevision,userId,{manager});
    const residencyNoopFile = {buffer:Buffer.from('name;criticality;data_residency\nAtlas renamed;high;fr, FR\n'),originalname:'residency-noop.csv'} as Express.Multer.File;
    const residencyNoopDry = await csv.import(residencyNoopFile,{dryRun:true,operation:'upsert'},{manager,tenantId:tenantA,userId}); assert.equal(residencyNoopDry.ok,true,JSON.stringify(residencyNoopDry.errors));
    const residencyNoop = await csv.import(residencyNoopFile,{dryRun:false,operation:'upsert'},{manager,tenantId:tenantA,userId}); assert.equal(residencyNoop.ok,true,JSON.stringify(residencyNoop.errors));
    let residencyApp:any = await crud.get(app.id,{manager}); assert.equal(Number(residencyApp.classification_revision),residencyRevision); assert.equal(residencyApp.classification_review_state,'reviewed');
    const residencyChangeFile = {buffer:Buffer.from('name;criticality;data_residency\nAtlas renamed;high;DE\n'),originalname:'residency-change.csv'} as Express.Multer.File;
    const residencyChange = await csv.import(residencyChangeFile,{dryRun:false,operation:'upsert'},{manager,tenantId:tenantA,userId}); assert.equal(residencyChange.ok,true,JSON.stringify(residencyChange.errors));
    residencyApp = await crud.get(app.id,{manager}); assert.ok(Number(residencyApp.classification_revision)>residencyRevision); assert.equal(residencyApp.classification_review_state,'stale');
    const file = {buffer:Buffer.from('name;criticality;cyber_criticality;recovery_wave;rpo_minutes\nCSV Atlas;Critical;High;vital;0\n'),originalname:'test.csv'} as Express.Multer.File;
    const dry=await csv.import(file,{dryRun:true,operation:'upsert'},{manager,tenantId:tenantA,userId}); assert.equal(dry.ok,true,JSON.stringify(dry.errors));
    const applied=await csv.import(file,{dryRun:false,operation:'upsert'},{manager,tenantId:tenantA,userId}); assert.equal(applied.ok,true,JSON.stringify(applied.errors));
    const imported=await manager.getRepository(Application).findOneByOrFail({name:'CSV Atlas',tenant_id:tenantA}); assert.equal(imported.criticality,'business_critical'); assert.equal(imported.cyber_criticality,'high'); assert.equal(imported.rpo_minutes,0);
    const exported=await csv.export({manager,tenantId:tenantA,language:'fr',fields:['name','criticality','cyber_criticality'],query:{filters:JSON.stringify({name:{filterType:'text',type:'equals',filter:'CSV Atlas'}})}}); assert.equal(exported.rows,1); assert.match(exported.content,/CSV Atlas;Critique;Élevée/,'export writes catalog names as the French screen shows them, not codes'); assert.doesNotMatch(exported.content,/business_critical/);
    const importedAudit=await manager.query("SELECT source FROM audit_log WHERE record_id=$1 AND table_name='applications'",[imported.id]); assert.ok(importedAudit.length);
    // Plaid parity with the Compliance tile. The tile reads the dashboard scope (no query: retired left out);
    // Plaid reads with include_inactive and its adapted filters, as query_entities does.
    const [{cutoff,dayAfter,recent}]=await manager.query(`SELECT to_char(CURRENT_DATE - INTERVAL '1 year','YYYY-MM-DD') AS cutoff, to_char(CURRENT_DATE - INTERVAL '1 year' + INTERVAL '1 day','YYYY-MM-DD') AS "dayAfter", to_char(CURRENT_DATE - INTERVAL '1 year' + INTERVAL '2 day','YYYY-MM-DD') AS recent`);
    const retiredApp=await crud.create({name:'Retired critical app',criticality:'high',data_class:'restricted',cyber_criticality:'low'},userId,{manager});
    await manager.query(`UPDATE applications SET lifecycle='retired' WHERE id=$1 AND tenant_id=$2`,[retiredApp.id,tenantA]);
    const boundary=await crud.create({name:'Tested exactly a year ago',criticality:'high',recovery_wave:'vital'},userId,{manager});
    await crud.update(boundary.id,{last_dr_test:cutoff as any},userId,{manager});
    const fresh=await crud.create({name:'Tested since',criticality:'high',recovery_wave:'vital'},userId,{manager});
    await crud.update(fresh.id,{last_dr_test:recent as any},userId,{manager});
    const tile=await list.classificationSummary({},{manager,tenantId:tenantA});
    const plaid=async(filters:Record<string,any>)=>{
      const adapted=adaptFilters(applicationsRegistry,filters);
      assert.deepEqual(adapted.ignored,[],JSON.stringify(filters));
      return (await list.list({include_inactive:true,limit:200,filters:adapted.filters},{manager,tenantId:tenantA})).total;
    };
    const notRetired={lifecycle:{not:['retired']}};
    assert.equal(await plaid({...notRetired,classification_review_state:['incomplete']}),tile.incomplete,'incomplete count matches the tile');
    assert.equal(await plaid({classification_review_state:['incomplete']}),tile.incomplete+1,'without the lifecycle filter Plaid also counts the retired application');
    for (const state of ['reviewed','stale'] as const) assert.equal(await plaid({...notRetired,classification_review_state:[state]}),tile[state]);
    const tileCatalog=await settings.getClassificationCatalog(tenantA,{manager});
    const active=(levels:Array<{rank:number;deprecated?:boolean}>)=>levels.filter((level)=>!level.deprecated).map((level)=>level.rank);
    const topBusiness={business_criticality_rank:{op:'eq' as const,value:Math.max(...active(tileCatalog.businessCriticalityLevels))}};
    const untested=await plaid({...notRetired,...topBusiness,last_dr_test:[null]});
    const stale=await plaid({...notRetired,...topBusiness,last_dr_test:{op:'before',value:dayAfter}});
    assert.ok(stale>=1,'a test exactly one year old counts as not recent, as on the tile');
    assert.equal(untested+stale,tile.attention.critical_without_recent_test,'no recent test: [null] plus before the day after the cutoff');
    assert.equal(await plaid({...notRetired,...topBusiness,recovery_wave:[null]}),tile.attention.critical_without_wave);
    assert.equal(await plaid({...notRetired,data_class_rank:{op:'eq',value:Math.max(...active(tileCatalog.dataClasses))},cyber_criticality_rank:{op:'eq',value:Math.min(...active(tileCatalog.cyberCriticalityLevels))}}),tile.attention.restricted_data_low_cyber);
    const sortedByTest=await list.list({include_inactive:true,limit:200,sort:'last_dr_test:DESC',filters:adaptFilters(applicationsRegistry,{last_dr_test:{op:'after',value:'2000-01-01'}}).filters},{manager,tenantId:tenantA});
    const testDates=sortedByTest.items.map((row:any)=>String(row.last_dr_test));
    assert.ok(testDates.length>=3&&testDates.every((date:string)=>/^\d{4}-\d{2}-\d{2}$/.test(date)),testDates.join(','));
    assert.deepEqual(testDates,[...testDates].sort().reverse(),'last_dr_test sorts newest first');
    assert.ok(testDates.indexOf(recent)<testDates.indexOf(cutoff));
    // The structure columns name the first suite by name and give its reference, for the list's link.
    const suiteA=await crud.create({name:'Aaa suite'},userId,{manager});
    const suiteZ=await crud.create({name:'Zzz suite'},userId,{manager});
    const member=await crud.create({name:'Suite member'},userId,{manager});
    for (const suite of [suiteZ,suiteA]) await manager.query('INSERT INTO application_suites(tenant_id,application_id,suite_id) VALUES ($1,$2,$3)',[tenantA,member.id,suite.id]);
    const structured=(await list.list({include_inactive:true,include:'structure',limit:200},{manager,tenantId:tenantA})).items.find((row:any)=>row.id===member.id) as any;
    assert.equal(structured.suites_count,2);
    assert.equal(structured.first_suite_name,'Aaa suite');
    const refs=new Map<string,string>((await manager.query('SELECT id,sequential_id FROM applications WHERE id = ANY($1)',[[suiteA.id,member.id]])).map((r:any)=>[r.id,r.sequential_id]));
    assert.ok(refs.get(suiteA.id));
    assert.equal(structured.first_suite_ref,refs.get(suiteA.id),'first_suite_ref is the reference of the suite named');
    assert.notEqual(structured.first_suite_ref,refs.get(member.id));
    await manager.query(`SELECT set_config('app.current_tenant',$1,true)`,[tenantB]);
    await assert.rejects(()=>crud.get(app.id,{manager}),/not found/i);
    await assert.rejects(()=>list.listRecoveryDependencies(app.id,{manager,tenantId:tenantB}),/not found/i);
    assert.equal((await list.list({include_inactive:true},{manager,tenantId:tenantB})).total,0);
    console.log('PASS: isolated PostgreSQL CRUD/review/settings-stability/usage-guard/list/rank/null/distinct/aggregate/copy/CSV residency no-op/change/tenant tests');
  } finally { await runner.rollbackTransaction(); await runner.release(); await dataSource.destroy(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
