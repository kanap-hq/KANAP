import type { LegalContent } from './types';

/* Legal text is ported verbatim from the previous marketing site so the
 * redesign doesn't alter the legal meaning. Any update to these documents
 * should go through your usual legal review process.
 */

const content: LegalContent = {
  privacy: {
    meta: {
      title: 'Privacy policy',
      description: 'How KANAP collects, uses, and protects personal data under GDPR.',
    },
    header: {
      eyebrow: 'Legal',
      title: 'Privacy policy',
      lastUpdated: 'Last updated: 20 December 2026',
    },
    body: `
<h2>Preamble</h2>
<p>KANAP (hereinafter "KANAP"), an SARL (limited liability company) registered with the RCS Saverne under number 939 098 190, whose registered office is located at 2, rue du Finhay, 67210 Obernai, France, attaches the highest importance to the protection of your personal data. This privacy policy (hereinafter the "Policy") aims to inform you in a clear and transparent manner about the processing of personal data implemented by KANAP in connection with the use of the online IT management platform "Kadratis" (hereinafter "the Platform").</p>
<p>KANAP undertakes to comply with the General Data Protection Regulation (GDPR) and French Law No. 78-17 of January 6, 1978 relating to data processing, files, and freedoms, as amended.</p>

<h2>1. Data controller</h2>
<p>The data controller for personal data collected via the Platform is KANAP, an SARL (limited liability company) registered with the RCS Saverne under number 939 098 190, whose registered office is located at 2, rue du Finhay, 67210 Obernai, France.</p>
<p>For data entered by customers into the Platform (budget data, financial information, user data within tenants), the customer organization acts as the data controller, and KANAP acts as the data processor.</p>

<h2>2. Personal data collected</h2>
<p>KANAP collects the following personal data from users of the Platform:</p>
<ul>
  <li><strong>Account information:</strong> First name, last name, email address, job title, organization name</li>
  <li><strong>Authentication data:</strong> Login credentials (passwords are hashed and never stored in plain text)</li>
  <li><strong>Usage data:</strong> Platform usage logs, session information, IP addresses</li>
  <li><strong>Financial data:</strong> Budget items, CAPEX/OPEX data, allocation information, contract details entered by users</li>
  <li><strong>Billing information:</strong> Company name, billing address, VAT number</li>
  <li><strong>Discovery call:</strong> If you schedule one, your name, email address, chosen date and the optional message you leave</li>
</ul>
<p>Payment information (credit card details) is not known to KANAP. It is processed directly by the secure payment platform (Stripe).</p>

<h2>3. Purposes of processing</h2>
<ul>
  <li><strong>Service provision:</strong> Data is necessary to provide access to the Platform, manage user accounts, and deliver the IT management service.</li>
  <li><strong>Service improvement:</strong> Usage data is used to improve the quality and functionality of the service, identify technical issues, and optimize performance.</li>
  <li><strong>Customer support:</strong> Data is used to respond to user inquiries, provide technical assistance, and resolve issues.</li>
  <li><strong>Billing and invoicing:</strong> Data is necessary to process subscriptions, issue invoices, and manage payments.</li>
  <li><strong>Security:</strong> Data is processed to ensure the security of the Platform, detect and prevent fraud, unauthorized access, and security incidents.</li>
  <li><strong>Legal compliance:</strong> Data is processed to comply with legal and regulatory obligations.</li>
  <li><strong>Trial messages:</strong> During a trial, three onboarding messages and the end-of-trial notice. Each message contains an unsubscribe link.</li>
  <li><strong>Discovery call:</strong> Organizing the call you requested.</li>
</ul>

<h2>4. Legal basis for processing</h2>
<ul>
  <li><strong>Contract performance:</strong> Processing is necessary to provide the Kadratis service (account management, Platform access, etc.), including steps taken at your request before subscribing (trial, discovery call).</li>
  <li><strong>Legitimate interest:</strong> Processing for service improvement, security, and fraud prevention is based on KANAP's legitimate interest in developing and providing a quality and secure service, as well as the trial messages, which you can unsubscribe from at any time.</li>
  <li><strong>Legal obligation:</strong> Processing may be necessary to comply with legal obligations (accounting, tax, anti-money laundering, etc.).</li>
  <li><strong>Consent:</strong> For certain optional features or communications, processing may be based on the user's explicit consent.</li>
</ul>

<h2>5. Data recipients</h2>
<p>KANAP may share your personal data in the following cases:</p>
<ul>
  <li><strong>Service providers:</strong> KANAP may use service providers (hosting, infrastructure, payment processing, email services, etc.) who may have access to personal data in the course of their duties. These providers are bound by confidentiality and security obligations and act as data processors under KANAP's instructions.</li>
  <li><strong>Legal obligations:</strong> KANAP may be required to disclose personal data to administrative or judicial authorities when required by law.</li>
</ul>
<p>KANAP undertakes not to share users' personal data for commercial purposes other than those mentioned above. KANAP will never sell or rent your personal data to third parties.</p>
<p>The service providers (sub-processors) that process personal data on behalf of KANAP for the cloud service are:</p>
<ul>
  <li><strong>Hetzner Online GmbH</strong> (Germany): hosting for the shared cloud (servers, database and files) and, at the customer’s option, storage for encrypted dedicated cloud backups.</li>
  <li><strong>OVHcloud</strong> (France): storage of encrypted shared cloud backups.</li>
  <li><strong>Cloudflare</strong> (United States): network, CDN and TLS termination in front of the servers, with contractual safeguards for transfers outside the European Union.</li>
  <li><strong>Resend</strong> (transactional email, United States): account activation, password reset and notification emails, and trial messages.</li>
  <li><strong>Stripe</strong> (payments, Ireland and United States): payment processing and subscription billing.</li>
  <li><strong>Anthropic</strong> (United States) or <strong>Mistral AI</strong> (European Union), provider of the built-in AI model of the cloud service, depending on which one KANAP has selected and the application shows: AI features are off by default. The built-in model receives no data until the workspace has accepted its provider and where it processes data, both named in the application. An administrator of the workspace gives this confirmation, which covers the assistant, the agents and scheduled processing. A new confirmation is asked if the provider or the location changes, and this policy is updated. KANAP only selects a provider and an offering whose terms exclude training its models on the data sent. Administrators can use their own model provider instead.</li>
  <li><strong>Cal.com</strong> (United States): scheduling of discovery calls.</li>
</ul>
<p>Customers who self-host Kadratis choose their own providers, and KANAP does not process their data. Customers of the cloud service who connect their own AI model provider choose that provider, and KANAP does not send their data to its built-in model.</p>

<h2>6. Data retention period</h2>
<ul>
  <li>Account data and the data entered by customers into the Platform are retained for the duration of the contract. On termination, they are deleted at the customer's request.</li>
  <li>A trial workspace without a subscription is removed from the platform thirty days after the trial ends.</li>
  <li>Deleting data from the platform does not immediately remove it from existing backups. Encrypted shared cloud copies stored with OVHcloud are protected from deletion for thirty days from creation.</li>
  <li>A sign-up whose activation link was never used is deleted after 90 days.</li>
  <li>Discovery call data is kept for at most sixty days after the call.</li>
  <li>Billing and invoicing data is retained for 10 years in accordance with French accounting and tax regulations.</li>
  <li>Payment data is not retained by KANAP and is managed directly by the payment processor (Stripe).</li>
</ul>

<h2>7. Data security</h2>
<ul>
  <li>HTTPS for all connections to the Platform</li>
  <li>Encryption at rest of secrets and credentials stored by the Platform (AES-256-GCM)</li>
  <li>Role-based access control and authentication mechanisms</li>
  <li>Shared cloud hosted in Germany with encrypted backups in France</li>
  <li>Password hashing using industry-standard algorithms (Argon2id)</li>
  <li>Multi-tenant isolation using Row-Level Security (RLS) in the database</li>
  <li>Source code published under AGPL v3, and a private channel to report vulnerabilities</li>
</ul>

<h2>8. User rights</h2>
<p>In accordance with the GDPR, you have the following rights regarding your personal data:</p>
<ul>
  <li>Right of access</li>
  <li>Right to rectification</li>
  <li>Right to erasure</li>
  <li>Right to restriction of processing</li>
  <li>Right to object</li>
  <li>Right to data portability</li>
  <li>Right to withdraw consent</li>
</ul>
<p>To exercise your rights, you can contact KANAP at <a href="mailto:contact@kadratis.com">contact@kadratis.com</a>. You also have the right to lodge a complaint with the French Data Protection Authority (CNIL).</p>

<h2>9. International data transfers</h2>
<p>The shared cloud is hosted in Germany and an encrypted backup is stored in France. The dedicated cloud is hosted in France by default. Customers choose their own S3-compatible storage or Hetzner in Germany for encrypted dedicated cloud backups. Some providers listed in section 5 may process personal data outside the European Union, for example Cloudflare for network traffic. In that case, KANAP ensures that appropriate safeguards are in place (the EU-US Data Privacy Framework or standard contractual clauses).</p>

<h2>10. Cookies and tracking technologies</h2>
<p>The kadratis.com website sets no advertising or analytics cookies and shows no cookie banner. We measure audience with Cloudflare Web Analytics, which works without cookies and without storing anything on your device. The contact and trial forms use Cloudflare Turnstile, a security check that tells people from automated programs. The website remembers your light or dark theme choice in your browser, only when you pick one.</p>
<p>The application uses only the cookies needed to sign in and keep your session. It also stores interface preferences, such as your theme and table layout, in your browser. You can remove them at any time in your browser settings.</p>

<h2>11. Modifications to the policy</h2>
<p>KANAP reserves the right to modify this Policy at any time. Users will be notified of changes by any means, including a notification on the Platform or by email.</p>

<p class="mk-legal__foot">For any questions regarding this privacy policy, please contact <a href="mailto:contact@kadratis.com">contact@kadratis.com</a>.</p>
`,
  },

  terms: {
    meta: {
      title: 'Terms of use',
      description: 'Terms governing the use of the Kadratis online IT management platform.',
    },
    header: {
      eyebrow: 'Legal',
      title: 'Terms of use',
      lastUpdated: 'Last updated: 11 November 2026',
    },
    body: `
<h2>Preamble</h2>
<p>These Terms of Use govern the access and use of the online IT management platform "Kadratis" (hereinafter "the Platform" or "the Service") published by KANAP, an SARL (limited liability company) registered with the RCS Saverne under number 939 098 190, whose registered office is located at 2, rue du Finhay, 67210 Obernai, France. Use of the Platform implies full acceptance of these Terms of Use.</p>

<h2>Article 1. Access to the platform and account creation</h2>
<p>1.1. Access to the Platform is reserved for users who have subscribed to a valid subscription, in accordance with the General Terms and Conditions of Sale (GTC) of KANAP.</p>
<p>1.2. To access the Platform, the user must create a personal account by providing accurate and complete information.</p>
<p>1.3. The user is responsible for maintaining the confidentiality of their login credentials. Any use of the account with these credentials is deemed to have been made by the user. In case of loss or theft, the user must immediately inform KANAP.</p>
<p>1.4. KANAP reserves the right to refuse access to the Platform or to suspend an account in case of violation of these Terms of Use or the GTC.</p>

<h2>Article 2. Use of the platform</h2>
<p>2.1. The Platform is made available for professional purposes. The user agrees to use it responsibly and in compliance with the law.</p>
<p>2.2. The user agrees not to: use the Platform for illegal purposes; attempt to access other users' data; publish inappropriate or defamatory content; share access with unauthorized third parties; use the Platform for commercial or advertising purposes other than its intended use; copy, reproduce, distribute, or modify the content without prior authorization.</p>
<p>2.3. KANAP reserves the right to modify, at any time, the features of the Platform.</p>

<h2>Article 3. User responsibility</h2>
<p>3.1. The user is solely responsible for their use of the Platform and the content they publish or share.</p>
<p>3.2. The user agrees not to harm the reputation of KANAP or the quality of its services.</p>
<p>3.3. The user is responsible for the security of their computer equipment and internet connection.</p>

<h2>Article 4. KANAP's responsibility and limitation</h2>
<p>4.1. KANAP undertakes to provide access to the Platform in accordance with the Service description.</p>
<p>4.2. KANAP does not guarantee the absence of errors or interruptions in the operation of the Platform.</p>
<p>4.3. KANAP cannot be held responsible for: the consequences of the user's use of the Platform; technical interruptions or malfunctions, internet connection issues, or force majeure events; the accuracy of data entered by the user or decisions made based on Platform reports.</p>
<p>4.4. KANAP's liability is in any event limited to the amount of the subscription paid by the user.</p>

<h2>Article 5. Confidentiality and data security</h2>
<p>5.1. KANAP undertakes to take all necessary technical and organizational measures to preserve the confidentiality of all information and data provided.</p>
<p>5.2. User data is stored on servers hosted in the European Union, with access control. Secrets and credentials stored by the Platform are encrypted at rest. KANAP implements industry-standard security practices.</p>
<p>5.3. KANAP employees and subcontractors who may have access to client data are bound by strict confidentiality obligations.</p>
<p>5.4. KANAP will not share, sell, or disclose client data to third parties, except with explicit consent, when required by law, or to trusted subcontractors under confidentiality agreements.</p>
<p>5.5. In the event of a data security incident, KANAP will notify affected clients within 72 hours.</p>

<h2>Article 6. Intellectual property</h2>
<p>6.1. The Kadratis software is published by KANAP under the GNU Affero General Public License version 3 (AGPL-3.0). The user's rights over its source code are those granted by that licence.</p>
<p>6.2. The Kadratis and KANAP names and their logos belong to KANAP. Use of the Platform grants no right over them; the <a href="https://github.com/kanap-hq/KANAP/blob/main/TRADEMARKS.md">Kadratis trademark policy</a> sets out what is allowed without permission.</p>
<p>6.3. Content created by the user remains the property of the user, but KANAP reserves the right to use aggregated and anonymized data for service improvement purposes.</p>

<h2>Article 7. Suspension or termination of account</h2>
<p>7.1. KANAP reserves the right to suspend or terminate a user's account in case of non-compliance with these Terms, abusive or fraudulent use, breach of the security, non-payment, or inappropriate behaviour.</p>
<p>7.2. In case of account termination, the user will lose access to the Platform and its content.</p>

<h2>Article 8. Personal data protection</h2>
<p>Personal data is processed in accordance with KANAP's privacy policy, available on the website.</p>

<h2>Article 9. Modifications to the terms of use</h2>
<p>KANAP reserves the right to modify these Terms of Use at any time. Continued use after modification implies acceptance.</p>

<h2>Article 10. Applicable law and disputes</h2>
<p>These Terms of Use are governed by French law. Any dispute will be subject to the exclusive jurisdiction of the French courts.</p>

<p class="mk-legal__foot">For any questions, please contact <a href="mailto:contact@kadratis.com">contact@kadratis.com</a>.</p>
`,
  },

  sales: {
    meta: {
      title: 'General terms and conditions of sale',
      description: 'Terms governing the purchase of Kadratis subscriptions.',
    },
    header: {
      eyebrow: 'Legal',
      title: 'General terms and conditions of sale',
      lastUpdated: 'Last updated: 11 November 2026',
    },
    body: `
<h2>Article 1. Purpose</h2>
<p>These General Terms and Conditions of Sale (GTC) govern the sale by KANAP (hereinafter "the Vendor"), an SARL (limited liability company) with a share capital of €1,000, registered with the RCS Saverne under number 939 098 190, whose registered office is located at 2, rue du Finhay, 67210 Obernai, France, of subscriptions to the online IT management platform "Kadratis".</p>

<h2>Article 2. Acceptance of the GTC</h2>
<p>Acceptance of these GTC is mandatory before any subscription and implies full acceptance by the Customer of these conditions.</p>

<h2>Article 3. Description of the service</h2>
<p>Kadratis is an online IT management platform designed for technology leaders and IT departments. The specific features are those described on the website at the time of subscription.</p>

<h2>Article 4. Subscription and pricing</h2>
<p>4.1. Access to the Service is offered under the subscription offers described on the pricing page. Rates are indicated in euros (EUR). The Vendor benefits from the VAT exemption of Article 293 B of the French General Tax Code (franchise en base de TVA): no VAT is charged, and invoices state "TVA non applicable, art. 293 B du CGI". Should the Vendor's VAT status change, VAT will apply to invoices issued after the date of that change.</p>
<p>4.2. Subscriptions include an unlimited number of users and workspaces. No per-user fee applies.</p>
<p>4.3. The rates applicable for subscriptions are displayed on the website at the time of subscription. Rates may be modified at any time, but such modifications will only apply to subscriptions entered into after the modification.</p>
<p>4.4. The customer will be informed in advance of any rate modification before the automatic renewal of their subscription.</p>
<p>4.5. Paying subscribers receive a 20% discount on consulting services. Consulting services and fixed-price service engagements are billed separately at rates displayed on the website.</p>

<h2>Article 5. Payment terms</h2>
<p>5.1. Payment is made by credit card via a secure payment platform (Stripe) or, for annual subscriptions only, by bank transfer on invoice. Direct debit is not offered.</p>
<p>5.2. For monthly subscriptions, the first payment is made upon subscription; subsequent payments each month on the anniversary date. Card payments are charged when the invoice is issued.</p>
<p>5.3. For annual subscriptions, the full annual amount is invoiced at the time of subscription, then at each renewal. It is charged to the card at once or, for payment by bank transfer, payable under 5.4.</p>
<p>5.4. Invoices paid by bank transfer (annual plans only) are payable within 30 days of the invoice date. In case of late payment, access to the Service may be suspended.</p>
<p>5.5. In case of payment refusal or failure, the Customer is notified and access may be suspended.</p>
<p>5.6. An invoice is issued for each payment and made available in the account area or sent by email.</p>
<p>5.7. Any amount unpaid on its due date bears, automatically and without prior notice, late-payment penalties at an annual rate equal to three times the French legal interest rate in force, from the day after the due date until full payment.</p>
<p>5.8. Any professional customer paying late also owes, by operation of law, a fixed recovery indemnity of €40 per invoice (Articles L441-10 and D441-5 of the French Commercial Code). The Vendor may claim additional compensation on supporting evidence when recovery costs exceed this amount.</p>
<p>5.9. No discount is granted for early payment.</p>

<h2>Article 6. Subscription duration and renewal</h2>
<p>6.1. <strong>Monthly subscription:</strong> entered into for one month, automatically renewable by tacit renewal. The Customer may cancel at any time from the account area, with 48h notice before renewal. Cancellation takes effect at the end of the current month.</p>
<p>6.2. <strong>Annual subscription:</strong> entered into for one year, automatically renewable by tacit renewal unless cancelled. The customer is notified by email 30 days before renewal. Cancellation requires 30 days' notice before the anniversary date. Annual subscription does not entitle to a refund in case of early cancellation.</p>
<p>6.3. <strong>Subscription changes:</strong> Customers may switch from monthly to annual billing at any time (prorated difference invoiced immediately, payable under Article 5) or from annual to monthly at the end of the current billing period. Customers may move between the hosted Service and a self-hosted deployment by contacting support. Data exports available in the application are free of charge. Assistance with such a move (installation, data transfer, configuration) is a service quoted and billed separately.</p>

<h2>Article 7. Right of withdrawal</h2>
<p>The Services are offered exclusively to professionals acting for the purposes of their business. No right of withdrawal applies.</p>

<h2>Article 8. Warranty and liability</h2>
<p>8.1. The Vendor undertakes to provide a Service in accordance with its description.</p>
<p>8.2. The Vendor cannot be held liable for interruptions or malfunctions, the accuracy of data entered by the customer, or indirect or consequential damages.</p>
<p>8.3. The Vendor's liability is limited to the amount of the subscription paid by the Customer over the preceding 12 months.</p>

<h2>Article 9. Intellectual property</h2>
<p>9.1. The Kadratis software is published by the Vendor under the GNU Affero General Public License version 3 (AGPL-3.0). The Customer's rights over its source code are those granted by that licence.</p>
<p>9.2. The subscription grants the Customer the right to use the hosted Service for its duration. It transfers no intellectual property right.</p>
<p>9.3. The Kadratis and KANAP names and their logos belong to the Vendor. The subscription grants no right over them.</p>
<p>9.4. The data entered by the Customer remains its property.</p>

<h2>Article 10. Personal data</h2>
<p>Personal data is processed in accordance with the Vendor's privacy policy.</p>

<h2>Article 11. Disputes and applicable law</h2>
<p>11.1. These GTC are governed by French law. All disputes shall be subject to the exclusive jurisdiction of the French courts.</p>
<p>11.2. In the event of a dispute, the parties agree to seek an amicable resolution before initiating any legal proceedings.</p>

<p class="mk-legal__foot">For any questions, please contact <a href="mailto:contact@kadratis.com">contact@kadratis.com</a>.</p>
`,
  },

  legal: {
    meta: {
      title: 'Legal notice',
      description: 'Publisher, hosting, and legal jurisdiction information for kadratis.com.',
    },
    header: {
      eyebrow: 'Legal',
      title: 'Legal notice',
      lastUpdated: 'Last updated: 11 November 2026',
    },
    body: `
<h2>Site publisher</h2>
<p><strong>KANAP</strong><br/>
SARL with a share capital of €1,000<br/>
RCS Saverne 939 098 190<br/>
SIRET: 939 098 190 00019<br/>
VAT number: FR04939098190 (VAT not applicable, art. 293 B of the French General Tax Code)<br/>
Registered office: 2, rue du Finhay, 67210 Obernai, France</p>
<p>Director of publication: Friedrich Eva</p>
<p>Kadratis™ is a trademark of KANAP, filed with the French trademark office (INPI).</p>

<h2>Contact</h2>
<p>Email: <a href="mailto:contact@kadratis.com">contact@kadratis.com</a></p>

<h2>Hosting</h2>
<p>The website kadratis.com is hosted by Hetzner Online GmbH, whose registered office is located at:</p>
<p>Hetzner Online GmbH<br/>
Industriestr. 25, 91710 Gunzenhausen, Germany</p>
<p>The servers are located in Nuremberg, Germany. Traffic to the website passes through Cloudflare, which provides the content delivery network and TLS protection.</p>

<h2>Applicable law and jurisdiction</h2>
<p>This website is governed by French law. In the event of a dispute relating to the use of the kadratis.com website and in the absence of an amicable agreement between the parties concerned, the French courts shall have sole jurisdiction.</p>
`,
  },
};

export default content;
