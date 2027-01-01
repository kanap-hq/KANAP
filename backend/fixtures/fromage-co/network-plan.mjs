// The network of Fromage & Co: one block of private addresses per site, cut into subnets, and the
// addresses of the main assets, written by the runner (setup-tenant.mjs) through the API. The second
// byte is the site (10 Paris, 20 Gouda, 30 Parma, 40 the caves, 50 New York, 70 AWS; 60 is a site the
// Netbox test inventory alone knows). The addresses follow that inventory (netbox/seed-netbox.mjs),
// so a sync finds the same ones. Descriptions go through the runner's `t`, so the translation
// generator reads them here (translations/fields.mjs, RUNNER_FILES).

/** The subnets of each site (the site codes of 18-assets.csv): CIDR, VLAN, network zone, description. */
export function networkSubnets(t) {
  return {
    'PAR-DC1': [
      ['10.10.10.0/24', 110, 'lan', t('Paris servers')],
      ['10.10.20.0/24', 120, 'management', t('Paris server management cards')],
      ['10.10.30.0/24', 130, 'storage', t('Paris storage network, hosts to the shared array')],
      ['10.10.40.0/24', 140, 'dmz', t('Paris DMZ, services published on the Internet')],
      ['10.10.50.0/24', 150, 'storage', t('Paris backup network')],
    ],
    'GOU-DC1': [['10.20.10.0/24', 210, 'lan', t('Gouda servers and network equipment')]],
    'PRM-SITE': [['10.30.10.0/24', 310, 'lan', t('Parma servers and network equipment')]],
    'PAR-CAVE': [['10.40.10.0/24', 410, 'industrial_lan', t('Cave gateways and sensors')]],
    'NYC-OFF': [['10.50.10.0/24', 510, 'lan', t('New York office')]],
    'AWS-EU': [
      ['10.70.10.0/24', null, 'public_cloud', t('La Boutique, web and API nodes')],
      ['10.70.20.0/24', null, 'public_cloud', t('La Boutique, databases')],
    ],
  };
}

/** The addresses of an asset, the main one first: address, and its type when it is not the host's. */
export const ASSET_ADDRESSES = {
  'PAR-ESX-01': [['10.10.10.11'], ['10.10.20.11', 'ipmi'], ['10.10.30.11', 'iscsi']],
  'PAR-ESX-02': [['10.10.10.12'], ['10.10.20.12', 'ipmi'], ['10.10.30.12', 'iscsi']],
  'PAR-ESX-03': [['10.10.10.13'], ['10.10.20.13', 'ipmi']],
  'PAR-ESX-04': [['10.10.10.14'], ['10.10.20.14', 'ipmi']],
  'PAR-ESX-05': [['10.10.10.15'], ['10.10.20.15', 'ipmi'], ['10.10.30.15', 'iscsi']],
  'PAR-SAN-01': [['10.10.10.21', 'management'], ['10.10.30.21', 'iscsi']],
  'PAR-SAN-02': [['10.10.10.22', 'management'], ['10.10.50.22', 'iscsi']],
  'PAR-FW-01': [['10.10.10.1'], ['10.10.40.1']],
  'PAR-FW-02': [['10.10.10.2'], ['10.10.40.2']],
  'PAR-ERP-01': [['10.10.10.41']],
  'PAR-ERP-02': [['10.10.10.42']],
  'PAR-DB-01': [['10.10.10.43']],
  'PAR-APP-01': [['10.10.10.44']],
  'PAR-WEB-01': [['10.10.40.45'], ['10.10.10.45', 'management']],
  'PAR-MON-01': [['10.10.10.46']],
  'PAR-AD-01': [['10.10.10.47']],
  'PAR-AD-02': [['10.10.10.50']],
  'PAR-VCENTER-01': [['10.10.10.51']],
  'PAR-SQL-01': [['10.10.10.52']],
  'PAR-SQL-02': [['10.10.10.53']],
  'PAR-SQL-CL01': [['10.10.10.54']],
  'PAR-ETL-01': [['10.10.10.55']],
  'PAR-ERP-QA-01': [['10.10.10.56']],
  'PAR-HR-01': [['10.10.10.58']],
  'PAR-BKP-01': [['10.10.10.57'], ['10.10.50.57', 'iscsi']],
  'GOU-FW-01': [['10.20.10.1']],
  'GOU-SW-01': [['10.20.10.3', 'management']],
  'GOU-ESX-01': [['10.20.10.11']],
  'GOU-NAS-01': [['10.20.10.21']],
  'GOU-SAGE-01': [['10.20.10.42']],
  'PRM-FW-01': [['10.30.10.1']],
  'PRM-SW-01': [['10.30.10.3', 'management']],
  'PRM-ESX-01': [['10.30.10.11']],
  'PRM-SAGE-01': [['10.30.10.42']],
  'CAVE-SW-01': [['10.40.10.3', 'management']],
  'CAVE-GW-01': [['10.40.10.11']],
  'CAVE-GW-02': [['10.40.10.12']],
  'CAVE-EDGE-01': [['10.40.10.21']],
  'NYC-FW-01': [['10.50.10.1']],
  'NYC-SW-01': [['10.50.10.3', 'management']],
  'NYC-AP-01': [['10.50.10.31', 'management']],
  'AWS-EC2-BOUTIQUE-1': [['10.70.10.11']],
  'AWS-EC2-BOUTIQUE-2': [['10.70.10.12']],
  'AWS-ECS-API-1': [['10.70.10.21']],
  'AWS-ECS-API-2': [['10.70.10.22']],
  'AWS-RDS-BOUTIQUE': [['10.70.20.11']],
};

/** The addresses of an asset as the assets API takes them, or null. Every subnet is a /24. */
export function assetAddresses(name) {
  return ASSET_ADDRESSES[name]?.map(([ip, type = 'host']) => ({ type, ip, subnet_cidr: ip.replace(/\d+$/, '0/24') })) ?? null;
}

/** Adds the subnets the settings do not have yet; those already there stay as they are. */
export async function ensureSubnets({ t, apiGet, apiPatch, ok }, locationIdByCode) {
  const { subnets = [] } = await apiGet('/it-ops/settings');
  const missing = Object.entries(networkSubnets(t)).flatMap(([code, rows]) => rows.map(([cidr, vlan, zone, description]) => ({
    location_id: locationIdByCode.get(code), cidr, network_zone: zone, description, ...(vlan ? { vlan_number: vlan } : {}),
  }))).filter((row) => !subnets.some((held) => held.location_id === row.location_id && held.cidr === row.cidr));
  if (missing.length) await apiPatch('/it-ops/settings', { subnets: [...subnets, ...missing] });
  ok(`Subnets ensured (${missing.length} added)`);
}
