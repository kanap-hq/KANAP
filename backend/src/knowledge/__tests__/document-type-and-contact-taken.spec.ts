import { ContactsService } from '../../contacts/contacts.service';
import { KnowledgeService } from '../knowledge.service';
import { expectCodedRefusal } from '../../common/__tests__/coded-refusal';

// The refusals of a document type name or a contact address that another record already has
// carry a code, which the screens word in their language. The repositories are in-memory
// stand-ins: no database.

/** A manager whose repositories answer `findOne` in turn with the rows given, and find `taken` by name. */
function managerWith(rows: unknown[], taken: unknown = null): any {
  const queue = [...rows];
  const builder: any = { where: () => builder, andWhere: () => builder, getOne: async () => taken };
  const repository = {
    findOne: async () => queue.shift() ?? null,
    createQueryBuilder: () => builder,
    manager: { query: async () => [] },
  };
  return { getRepository: () => repository };
}

async function testDocumentTypeTaken() {
  const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
  const expected = { status: 400, code: 'DOCUMENT_TYPE_NAME_TAKEN', message: 'Document type already exists', params: { name: 'Runbook' } };
  await expectCodedRefusal(expected, () => svc.createType({ name: ' Runbook ' }, { manager: managerWith([], { id: 'type-2' }) }));
  await expectCodedRefusal(expected, () => svc.updateType('type-1', { name: 'Runbook' }, {
    manager: managerWith([{ id: 'type-1', name: 'Guide', is_system: false }], { id: 'type-2' }),
  }));
}

async function testContactEmailTaken() {
  const svc: any = Object.create(ContactsService.prototype);
  svc.findSupplierRole = async () => null;
  const expected = { status: 400, code: 'CONTACT_EMAIL_TAKEN', message: 'A contact with this email already exists' };
  await expectCodedRefusal(expected, () => svc.create({ email: 'Anna@Example.test' }, {
    tenantId: 'tenant-1', manager: managerWith([{ id: 'contact-2' }]),
  }));
  await expectCodedRefusal(expected, () => svc.update('contact-1', { email: 'anna@example.test' }, {
    tenantId: 'tenant-1', manager: managerWith([{ id: 'contact-1', email: 'old@example.test', supplier_id: null }, { id: 'contact-2' }]),
  }));
}

async function main() {
  await testDocumentTypeTaken();
  await testContactEmailTaken();
  console.log('document-type-and-contact-taken.spec: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
