# Billing

Manage your subscription, your invoicing information and your invoices.

## Where to find it

- Module: **Administration**
- Path: **Administration → Billing**
- Route: `/admin/billing`
- Permission: `billing:reader` to open the page. A reader sees the same fields and buttons, greyed out. Every change and every action needs a billing admin: `billing:admin`, or the Administrator role
- Available on the cloud service only

## Subscription Overview

The top of the page sums up your subscription in two lines:
- The plan, the billing frequency and the amount, for example "Kadratis Cloud · Annual · €2,490.00 / year". The subscription includes unlimited users, billed monthly or annually.
- The status (Active, Trialing, Past due, Canceled, etc.), the renewal date and the payment method, for example "Active · renews 7 Oct 2027 · Visa •••• 4242".

Without a running subscription (a trial, an expired trial or an ended subscription), only the status is shown. During a trial, it comes with the trial end date and the number of days remaining.

During a trial, a pill in the top bar also shows the days left, for example "Trial: 9 days". For billing administrators it opens this page. Hover over it to see the trial end date. Once the trial has expired, a banner takes its place.

When a trial ends without a subscription, the workspace stays readable for 30 days. It is then deleted with all its data. Subscribing before that date keeps the workspace as it is. Once the trial has expired, the banner at the top of every page gives this date to all users.

On the cloud service, the person who started the trial receives a few e-mails from Kadratis during the trial, and a thank-you when the workspace subscribes. Each trial e-mail ends with a link that stops the next ones in one click. The thank-you is sent in any case.

When a switch to monthly billing is planned, a third line shows it, for example "Switches to monthly on 7 Oct 2027." Click **Keep annual** on that line to cancel the switch.

Once the subscription is cancelled in the Stripe customer portal, the second line shows its end date in place of the renewal date, for example "Active · ends 7 Oct 2027". Click **Don't cancel** on that line to open the portal and take the cancellation back. Requires billing admin. While the cancellation is set, **Change plan** is greyed: take the cancellation back first.

## Actions

- **Choose plan** / **Change plan**: Open the plan dialog to subscribe or switch between monthly and annual billing. Requires billing admin.
- **Manage payment**: Open the Stripe customer portal to update the payment method, cancel, or make other changes. Only available once you have subscribed.

Without a running subscription (expired trial, ended subscription), the plan selection dialog opens automatically when you visit the Billing page.

## Unpaid invoice

When the latest invoice is not paid, a line under the status says so:
- Card: "Payment refused on 10 Nov 2026: insufficient funds."
- Bank transfer: "Invoice KAN-0041 of €2,490.00 was due on 3 Nov 2026."

A second line gives the date access becomes limited, at the latest 14 days after the invoice (14 days after its due date for a bank transfer), or since when it is limited. Until that date the workspace stays usable, and a banner at the top of every page shows the date; billing administrators also see the amount due. Once access is limited, billing administrators are taken to this page.

To pay, click **Update card and pay**: the Stripe customer portal opens to update the card, and on your return the invoice is charged on the new card at once. If the card has not changed, **Open invoice** pays it with the same card on the invoice page. For a bank transfer, **Pay invoice** opens the invoice with the bank details; for an invoice Stripe has stopped retrying, it opens the invoice page to pay by card. Requires billing admin.

**Change plan** stays greyed until the invoice is paid.

## Subscribing

To subscribe, the invoicing information must be complete: company, email, address, country and, in the European Union, the VAT number (see [Invoicing Information](#invoicing-information)). If something is missing, the **Choose a plan** dialog lists the missing fields and the pay buttons stay disabled. Click **Complete invoicing information** to close the dialog and go to the first missing field. Once the details are saved, the pay buttons become available.

Tick **I accept the general terms of sale** before you pay. You also tick it each time you change plan.

You can pay in two ways:
- **Pay by card**: for monthly or annual billing. Stripe's payment page opens. The card is charged each time an invoice is issued.
- **Pay by bank transfer**: for annual billing only. Kadratis issues the invoice and opens it. The invoice is payable within 30 days.

No VAT is charged. Each invoice states "TVA non applicable, art. 293 B du CGI".

## Changing plan

Open **Change plan**, pick the billing interval and confirm with **Change plan (card)** or **Change plan (bank transfer)**.

- **Monthly to annual**: the change applies at once. A new annual period starts today, the unused part of the current month is credited, and the difference is invoiced. With a card, it is charged right away. If your bank asks you to confirm the payment, the payment page opens and the plan changes once the invoice is paid. With a bank transfer, the invoice is payable within 30 days.
- **Annual to monthly**: the change applies at the end of the annual period. Until then, the page shows "Switches to monthly on" followed by the date. Click **Keep annual** to stay on annual billing.

Moving from bank transfer to card requires a saved card. If you have none, a Stripe page asks you to add one, then the plan dialog reopens so you can confirm the change.

Changing the plan of a running card subscription does not require complete invoicing information. A change paid by bank transfer does.

## Invoicing Information

These details appear on your invoices. Kadratis copies them to your Stripe customer record when you subscribe and each time a field is saved.

The section holds the company, email, recipient name, phone, address (line 1, line 2, postal code, city, state/province), country and VAT number.

Each field is saved on its own, with no save button. A text field is saved when you leave it or press Enter, and the country as soon as you pick it. "Saving..." and then "Saved" appear at the top right of the page. A value the server refuses shows its reason under the field, and the field shows the saved value again. A text still being typed when you leave the page is saved first. To remove a value, clear the field and leave it.

The **Country** field is a searchable list. A country entered as free text in an earlier version shows empty until you pick a country from the list.

Required fields are marked with an asterisk:
- **Company**
- **Email**
- **Address line 1**, **Postal code** and **City**
- **Country**
- **VAT number**, when the country is in the European Union

You can leave the details incomplete and finish them later. While something is missing, a line under the fields lists it, for example "Required before subscribing: email, city." The details must be complete before you can subscribe.

Earlier versions of Kadratis had a separate customer information card. If you filled it in, its values appear in the matching empty invoicing fields, and they are saved as invoicing information the next time you change a field.

For a country in the European Union, the VAT number is sent to Stripe and printed on your invoices. If Stripe does not accept it, Kadratis shows "The VAT number was not accepted. Check it in the invoicing information." Correct the number and try again.

## Invoice History

Your invoices are listed in a table below the invoicing information:
- Invoice number and date
- Amount
- Status (Draft, Open, Paid, Void, Uncollectible)
- **View**: Open the invoice in Stripe's hosted viewer
- **Download**: Download the invoice PDF

The five most recent invoices are shown first. Click **Show all** to see the others.

Each invoice is also sent by email to the invoicing email address. The PDF is in A4 format. Its language follows the country of the invoicing address: French for France and Monaco, German for Germany and Austria, Spanish for Spain, English for other countries. For a French company, the invoice also shows its SIREN, taken from the VAT number.
