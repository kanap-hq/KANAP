/**
 * Helpers to build JSON-LD snippets consistent with the old site's
 * structured data and Google's current guidance.
 */

export function organizationLd(site: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Kadratis',
    legalName: 'KANAP SARL',
    url: site,
    logo: new URL('/logo.svg', site).href,
    sameAs: ['https://github.com/kanap-hq/kanap', 'https://www.linkedin.com/company/kadratis/'],
  };
}

/** Site identity for search engines: the name they show for kadratis.com. */
export function websiteLd(site: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Kadratis',
    url: site,
    inLanguage: ['en', 'fr', 'de', 'es'],
    publisher: { '@type': 'Organization', name: 'Kadratis', legalName: 'KANAP SARL', url: site },
  };
}

export function softwareApplicationLd(site: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Kadratis',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Linux (self-hosted)',
    url: site,
    description:
      'Open source IT governance platform: IT budget (OPEX and CAPEX, landing, chargeback, cost per FTE), application landscape, project portfolio and documentation in one record, with Kad, a built-in AI agent. AGPL v3 licensed. Self-host for free, add standard or Enterprise support, or choose shared or dedicated Kadratis Cloud.',
    offers: [
      { '@type': 'Offer', name: 'Self-hosted', price: '0', priceCurrency: 'EUR' },
      { '@type': 'Offer', name: 'Standard support for self-hosting (annual)', price: '2490', priceCurrency: 'EUR' },
      {
        '@type': 'Offer',
        name: 'Shared Kadratis Cloud with standard support (annual)',
        description: 'Shared Kadratis Cloud includes 1,500 Kad messages per month.',
        price: '2490',
        priceCurrency: 'EUR',
      },
      {
        '@type': 'Offer',
        name: 'Shared Kadratis Cloud with standard support (monthly)',
        description: 'Shared Kadratis Cloud includes 1,500 Kad messages per month.',
        price: '249',
        priceCurrency: 'EUR',
      },
      {
        '@type': 'Offer',
        name: 'Enterprise support for self-hosting or dedicated Kadratis Cloud (annual)',
        description: 'Dedicated Kadratis Cloud includes 10,000 Kad messages per month. Hosting on SecNumCloud-qualified infrastructure is quoted separately.',
        price: '12490',
        priceCurrency: 'EUR',
        url: new URL('/contact', site).href,
      },
    ],
    publisher: { '@type': 'Organization', name: 'Kadratis', legalName: 'KANAP SARL', url: site },
  };
}

export function breadcrumbLd(
  site: string,
  trail: { name: string; url: string }[],
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: new URL(item.url, site).href,
    })),
  };
}

export function personLd(
  site: string,
  person: { name: string; jobTitle: string; image: string; sameAs: string[] },
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: person.name,
    jobTitle: person.jobTitle,
    image: new URL(person.image, site).href,
    url: new URL('/about', site).href,
    sameAs: person.sameAs,
    worksFor: { '@type': 'Organization', name: 'Kadratis', legalName: 'KANAP SARL', url: site },
  };
}
