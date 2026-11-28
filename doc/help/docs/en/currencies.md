# Currencies

The Currencies page (**Budget management > Settings > Currencies**) is where you configure how currencies are stored, displayed, and converted across your workspace. It controls the tenant-wide reporting currency, the default currency of new budget lines and contracts, and optional restrictions on which currencies can be used.

## Who can see and change it

Currencies are a budget setting. The page sits with the other budget settings in [Budget settings](budget-operations.md).

- **Open the page**: Budget settings and operations at Reader level (`budget_ops:reader`), as the built-in Budget Member. A reader sees the same fields and rates, read-only, without the **Operations** section and without **Enter a rate**. The built-in Budget Reader reads the budget lines and not their settings: it does not see the page.
- **Change settings, refresh the rates and enter manual rates**: Budget settings and operations at Admin level (`budget_ops:admin`).
- **Use currencies on items**: OPEX and CAPEX users pick from the allowed currencies in their line forms, without opening this page.

A person whose data access is limited does not see the page. The **Settings** permission of the IT landscape does not give access to currencies. It covers the IT landscape settings only.

For background on currency concepts and conversion mechanics, see the Currency Management guide.

## The settings

The three currencies are chosen in the list of ISO currencies: type a code or a name, for example `CHF` or `Swiss`, then pick the currency.

### Reporting Currency
The **tenant-wide currency** used for all reports, totals, and list displays. When you change this currency:
  - All OPEX and CAPEX yearly columns convert to the new reporting currency
  - Totals in reports recalculate using the new base
  - **Your stored item data remains unchanged**: only display and conversion are affected

**Example**: If you switch from EUR to USD, your OPEX list totals will show in USD, but each line's stored currency (EUR, GBP, etc.) stays the same.

**Tip**: Choose a reporting currency that matches your group's financial reporting standard (e.g., EUR for European headquarters, USD for US-based groups).

### Default currency
The currency that **prefills** when you create a new budget line, OPEX or CAPEX, or a new contract. This doesn't restrict what currencies you can select. It just saves time by offering a sensible default.

**Example**: If most of your budget lines and contracts are in EUR, set this to EUR. Users can still manually select GBP, USD, or any other allowed currency.

### Allowed currencies
The currencies users can select when creating or editing OPEX and CAPEX lines. The field lists their codes on one line, with **+N** when they do not fit. Open it and tick a currency to add it, or untick it to remove it; type a code or a name to find one.

  - **Empty (default)**: Users can select any ISO currency. The empty field reads **All currencies**
  - **A list** (e.g., EUR, USD, GBP): Only these currencies appear in the line forms
  - **The reporting currency and the default currency are always allowed**: as soon as the list holds a currency, Kadratis adds the reporting currency and the default currency to it. Their rows stay ticked and inactive, with the reason on the right. Choosing a new default currency adds it to the list
  - **Back to every currency**: tick **All currencies** at the top of the list. The list empties, and every currency is allowed again. Unticking the other currencies one by one keeps the list to the reporting currency and the default currency

**Why use this?**
Limiting allowed currencies helps when:
  - Your FX data source doesn't cover exotic currencies
  - You want to enforce standardization across teams
  - You need to prevent errors from mistyped or outdated codes

**Tip**: Leave this empty unless you have a specific reason to restrict. If you do restrict, include all currencies your teams actively use (e.g., EUR, USD, GBP, CHF, PLN).

## Saving changes

Each field is saved as soon as you choose a value: there is no Save button. The page header says **Saving…**, then **Saved**. Each change is recorded in the audit log, with the settings before and after.

When the server refuses a value, the field shows the stored value again and the reason appears under it.

When a change brings in a currency that was not among the reporting, default and allowed currencies, Kadratis fetches the rates of the current year for it, and writes the result beside **Refresh rates** (see [Refresh rates](#refresh-rates)). For the allowed currencies, the fetch starts when you close the list, once for every currency ticked. Removing a currency, or emptying the allowed list, fetches nothing.

**Important**: Changing the reporting currency immediately affects how lists and reports display values. Plan this change during a maintenance window if you need consistent reporting periods.

### Changing the reporting currency

When you choose a new reporting currency, a confirmation dialog opens first, for example **Change the reporting currency to USD?**. It lists what the change does:

  - Every amount is converted to the new currency at that year's rate. Rates are fetched for the years in use.
  - The manual rates entered against the current reporting currency no longer apply. The dialog lists them by currency, year and rate. They apply again if you choose the current currency again later.
  - For each year with frozen budget versions: these versions keep the rates from when they were frozen, converted to the new currency at that year's rate (see [Frozen years](#frozen-years)).
  - The new currency will be added to the allowed currencies, when the list does not hold it yet.

The last three points show only when they apply. Click **Change the currency** to save. **Cancel**, or the Escape key, puts the current currency back in the field and saves nothing.

Kadratis then fetches the rates of the new currency for every year in use: the budget years (frozen ones included), the years with a company turnover, the years the contracts page shows, and the current calendar year with the year before and the year after. The page waits for the result and writes it beside **Refresh rates**, as for a [refresh](#refresh-rates).

## Refresh rates

In the **Operations** section, **Refresh rates** fetches the rates at once for the previous, current and next calendar years, every year of the missing rates block, and every year that already has budget amounts. It runs without a confirmation.

**When to use it**:
  - When you need up-to-date spot rates for the current year
  - If you suspect rates are stale or missing
  - Before generating reports for stakeholders

**What happens**:
  - The button stays off while Kadratis fetches the rates, for up to 20 seconds
  - The result is then written beside the button: the number of rates fetched, for example **12 rates fetched.**, followed by the pairs still without a rate, for example **Still missing: BRL 2026.**, or by **Every currency in use has a rate.**
  - When the fetch brings in no new rate and every currency in use already has one, the result says **Exchange rates are up to date.** When some pairs are still missing, it says **No new rate was fetched.** and names them.
  - When the sources did not answer, the result says so in red, and the rates already stored stay in place. On an installation without access to the rate sources, this is the answer every time: enter the rates by hand (see [Manual rates](#manual-rates))
  - When the fetch takes longer, the result reads **Synchronisation continues in the background.** The table and the missing rates block update once it ends
  - When a refresh is already running, Kadratis adds your years to it, so no request is lost

**Automatic refresh**: The system also refreshes rates automatically every 30 days when a user logs in (covers Y-1, Y, Y+1). When a list, a report or the contracts page needs a rate that the snapshot of its year does not have (a currency first used since, or a year without a snapshot), the system fetches that year in the background as soon as it is read, and the next display uses the new rate. **Refresh rates** gives you the result at once when you need it.

**Which currencies are fetched**: the currencies of budget lines, companies and contracts, plus the reporting, default and allowed currencies.

**Rates already known are kept**: when a source no longer returns a currency on a later refresh, the rate stored for that year stays in place.

**Years not yet published**: the World Bank publishes the average of a year some months after it ends (the year just ended usually around mid-year). Until then, a past year uses the nearest published year, and the table marks that rate as an **estimate**. The real value replaces it on the first refresh after publication. The current year uses the live rate. When the live rate is unavailable, it uses the latest published year, also marked as an estimate.

**Tip**: When you add a currency to Allowed Currencies, Kadratis fetches its rates of the current year when you close the list. Run **Refresh rates** to fetch the other years before users start creating lines in that currency.

## Exchange rates

Below the settings, the **Exchange rates** section shows the most recent exchange rates captured for each fiscal year, in the current reporting currency. The reporting currency comes first, then the other currencies in alphabetical order. A row is a currency in use: the default currency, an allowed currency, or a currency of a budget line, a company or a contract. A currency with a manual rate stays in the table even when it is no longer in use. After a change of reporting currency, the former one also shows for the years of frozen versions, since they convert through it. Rates stored for a previous reporting currency are not shown.

**Columns**:
  - **Currency**: The ISO 3-letter code
  - **Fiscal year columns**: One column per year with data (e.g., 2023, 2024, 2025)
  - **Rate values**: Exchange rate to your reporting currency, in the number format of your language, with up to 6 decimals and no trailing zeros
  - **Source label**: Shows the data source for each year:
      - **Annual avg**: World Bank annual average (historical years)
      - **Quarterly avg**: World Bank quarterly average (if available)
      - **Live spot**: Current spot rate from ExchangeRate-API (current year)
      - **Forward estimate**: Current year's rate reused for future years
  - **Marks in the cells**: an asterisk (*) after a rate entered by hand, explained by the note **Rate entered manually** under the table (shown only when the table has such a rate); **estimate** next to a rate taken from the nearest published year (hover the mark for the reason)
  - **Missing rate**: a pair with no rate shows `—` in the warning colour

**Example**:
If your reporting currency is EUR:

| Currency | 2024 (Annual avg) | 2025 (Live spot) | 2026 (Forward estimate) |
|----------|-------------------|------------------|-------------------------|
| EUR      | 1                 | 1                | 1                       |
| CHF      | 0.9621            | 0.9655           | 0.9655                  |
| GBP      | 1.1753            | 1.182            | 1.182                   |
| USD      | 0.92582           | 0.9312           | 0.9312                  |

**Reading the table**:
  - Rates show how many units of your reporting currency equal 1 unit of the listed currency
  - If a rate shows `—`, no data is available. Budget line amounts in that currency are left out of totals for that year (see [Conversion mechanics](#conversion-mechanics-quick-reference))
  - Rates are captured at the time of sync and remain stable until the next refresh

**Tip**: If you see missing rates (`—`), check that the currency code is valid and commonly published. Consider limiting Allowed Currencies to avoid exotic codes without data. You can also enter the rate yourself (see [Manual rates](#manual-rates)).

### Missing rates

Above the table, a block lists every currency and year in use that has no rate, under a title such as **2 exchange rates missing**. Each line explains that no source publishes this rate yet, so amounts in this currency are left out of totals until it has one. When nothing is missing, the block reads **Every currency in use has a rate.**

A pair counts as in use when a budget line, a company's figures or a contract needs it. For a contract, that is each year the contracts page shows (the current year, the two that follow, and the previous year when the budget has lines for it) in which the contract runs. The contracts page and this block therefore name the same missing years. Opening the page also asks the sources again for the years in the list.

### Manual rates

When no source publishes a rate, or when your finance team uses its own rates, you can enter a rate for one currency and one year.

  1. Click the cell of the currency and year in the table, or click **Enter a rate** next to a line of the missing rates block. The **Enter a rate** link of a warning elsewhere in Kadratis also leads here: it opens the dialog directly when the warning names a single currency and year, and otherwise highlights the missing rates block for a few seconds.
  2. In the **Manual exchange rate** dialog, type the rate in your reporting currency for 1 unit of the selected currency (for example **Rate in EUR for 1 USD**), with the decimal mark of your language. When the year before or after has an automatic rate, the field shows it as a guide, for example **Automatic rate for 2025: 0.9312**. Otherwise it suggests the average rate of the year published by your central bank or your treasury.
  3. Click **Save**. The cell then shows the rate followed by an asterisk (*).

The dialog checks the value before saving: a rate is required, must be a number greater than 0, cannot exceed 1,000,000,000, and must not round to 0 at 6 decimals. The message under the field says which rule applies.

A manual rate replaces the automatic rate for this year until you remove it. Later refreshes do not overwrite it. To go back to the automatic rate, open the cell and click **Remove manual rate**: the automatic rate will be fetched again.

When the year has frozen budget versions, a new or removed manual rate does not reach them, and the page says so, for example **The 2 frozen versions of 2026 keep the rate from when they were frozen.**

Good to know:
  - Only people with the Admin level on Budget settings and operations can enter, change or remove a manual rate.
  - Each entry, change and removal is recorded in the audit log.
  - A frozen year keeps the rates captured when it was frozen, manual and estimated ones included (see [Frozen years](#frozen-years)).
  - A manual rate is entered against the current reporting currency. After a change of reporting currency, manual rates entered for the old one no longer apply. They apply again if you change the reporting currency back to that one.
  - The reporting currency always has a rate of 1 and takes no manual rate.

## CSV import and export

### Export
The [budget file](budget-file.md#export) exported from the budget lines list writes each line's amounts in the line's **own currency**. The `currency` column names it. The file converts nothing to the reporting currency, so you can import it again as it is.

**Example** (CSV in English, yearly totals of the `budget` column for 2026 and 2027, some columns left out as `...`):
```
nature,item_number,name,...,currency,effective_start,end_of_validity,notes,budget_2026,budget_2027,kanap_token
opex,BL-12,SaaS licence,...,GBP,2026-01-01,,,12000.00,12000.00,...
```

### Import
When you [load a budget from a spreadsheet](budget-file.md), the `currency` column must contain **standard ISO 3-letter codes**.

**Validation**:
  - If **Allowed Currencies** are configured, a row with an unlisted code is refused
  - The reporting currency and the default currency are always accepted, since the list always holds them

**Example**:
If Allowed Currencies holds EUR, USD and GBP and a row of the file has `CHF` in its `currency` cell, the check lists that row among its **Errors**, on the `currency` column, with the message **Currency CHF is not allowed.** A file with one error loads nothing.

**Tip**: Export a template, check the allowed currencies list, and ensure your import file uses only those codes.

## Status and historical data

When you change settings:
  - **Reporting currency**: Affects display immediately; stored amounts do not change, and each year is converted to the new currency with the rates described in [Conversion mechanics](#conversion-mechanics-quick-reference)
  - **Default currency**: Only affects new budget lines and contracts; existing ones keep their currencies
  - **Allowed currencies**: Existing lines are not validated retroactively. Restrictions apply only to new or edited lines

## Conversion mechanics (quick reference)

Amounts are stored in their own currency and converted when they are displayed. Each year uses the latest rates captured for that year, whatever the date the amounts were entered. When a sync captures new rates for a year, the amounts of that year are converted with them from then on, unless the year is frozen (see [Frozen years](#frozen-years)).

### Past years
World Bank annual average rates are used. These are stable and don't change once published. Until the World Bank publishes a year, the nearest published year stands in, marked as an estimate.

### Current year
Live spot rate from ExchangeRate-API is used (falls back to the latest annual rate, marked as an estimate, if unavailable). Refreshes when you run **Refresh rates** or during automatic 30-day refresh.

### Future years
Reuse the current year's rate as a forward estimate. This provides budget planning guidance but should be reviewed as those years approach.

### Frozen years
Freezing the default budget column of a year fixes that year's rates for the type you freeze (OPEX or CAPEX): Kadratis refreshes the year's rates, then keeps that set for every amount of the year, even when newer rates arrive. If the reporting currency changes later, these amounts keep the frozen rates and then convert into the new reporting currency at that year's rate of the former one. Without that rate, they are left out of the totals and named like any missing rate: the former reporting currency then shows in the missing rates block for that year, and a manual rate fills it. Unfreezing the default column releases them. See [Freezing the default column fixes the exchange rates](budget-operations.md#freezing-the-default-column-fixes-the-exchange-rates).

**Missing rate**: When a year has no rate for a currency in use, the budget line amounts in that currency are left out of every total in the reporting currency for that year. This covers the budget lines list, the Budget management section of the home page, the budget and chargeback reports, the contracts and the Relations tabs of applications and technologies. The screen says so where it matters:

- A one-line warning names what is left out, for example "Excluding 3 lines with no exchange rate: USD 2026." It shows under the totals of the budget lines list, on the overview tiles, at the top of each budget and chargeback report, and under the budget figures of contracts, applications and technologies. People with the Admin level on Budget settings and operations also see **Enter a rate**, which opens this page on the missing rate.
- On the line itself, the amount shows in its own currency with a small orange mark. Hover the mark to read, for example, "No USD exchange rate for 2026: left out of totals."

Kadratis fetches the rates of that year in the background (at most once every six hours per year), so the next display uses the new rate once the source publishes it. To spot missing rates, check the missing rates block above the exchange rates table, and run **Refresh rates** to fetch the rates at once. Entering a [manual rate](#manual-rates) fixes it immediately.

## Ask the assistant

[Kad](ai-assistant.md#tool-calls) reads the currencies and the rates of this page for anyone with read access to the budget. Ask, for example: "What is the USD rate for 2026?"

## Tips

  - **Set reporting currency once**: Changing it mid-year affects all reports. If you must change it, do so at year-end.
  - **The default currency saves time**: Set it to the currency your teams use most frequently.
  - **Restrict currencies intentionally**: Only use Allowed Currencies if you have a clear reason (e.g., FX data coverage, compliance, standardization).
  - **Refresh rates proactively**: Before generating reports, or when rates seem stale.
  - **Check the exchange rates table**: Use it to verify rates are reasonable and complete before finalizing reports.
  - **Use consistent ISO codes**: Always use 3-letter codes (EUR, USD, GBP), never symbols (€, $, £) or numeric codes.

## Common scenarios

### Scenario 1: Changing the reporting currency
Your group switches from EUR-based to USD-based reporting.

**Steps**:
  1. Go to **Budget management > Settings > Currencies**
  2. Choose `USD` in Reporting Currency
  3. Read the confirmation dialog (manual rates that stop applying, frozen versions), then click **Change the currency**
  4. Read the result of the rate fetch beside **Refresh rates**. For each pair still missing, enter a manual rate or run **Refresh rates** later
  5. Verify that the exchange rates table now shows rates in USD (every rate is relative to USD)
  6. Check OPEX and CAPEX lists: totals and yearly columns now display in USD

**Result**: All reports, dashboards, and lists show USD. Your stored line data (each line's own currency) remains unchanged.

### Scenario 2: Restricting currencies for compliance
Your finance team requires all spend to be recorded in EUR, USD, or GBP only.

**Steps**:
  1. Go to **Budget management > Settings > Currencies**
  2. Tick EUR, USD and GBP in Allowed Currencies. Each tick is saved at once. When you close the list, the rates of the current year are fetched for the new currencies, in one go
  3. Run **Refresh rates** to ensure rates are available for the other years too

**Result**: Users can only select EUR, USD, or GBP when creating or editing lines. Attempts to import other currencies will fail with a clear error message.

### Scenario 3: Adding a new currency mid-year
Your company starts operations in Switzerland and needs to track CHF spend.

**Steps**:
  1. Go to **Budget management > Settings > Currencies**
  2. Add CHF to Allowed Currencies. Kadratis saves it, then fetches its rates of the current year when you close the list
  3. Click **Refresh rates** to fetch the other years
  4. Verify CHF appears in the exchange rates table with valid rates

**Result**: Users can now select CHF for new lines. The FX rates table includes CHF with current and historical rates for accurate conversions.

### Scenario 4: Preparing for annual budget cycles
It's December, and you're preparing for next year's budget planning.

**Steps**:
  1. Go to **Budget management > Settings > Currencies**
  2. Click **Refresh rates** to refresh rates for the upcoming year
  3. Check the exchange rates table to see the forward estimates for the next year
  4. Note that future year rates are forward estimates (reusing current year's rate). Review them as the year approaches

**Result**: Your budget forecasts for the next year use the latest available rates. Teams can plan CAPEX and OPEX with reasonable currency assumptions.

## Frequently asked questions

**Q: What happens if I change the reporting currency mid-year?**
A: All reports and lists immediately convert to the new currency. Historical data remains intact: only the display currency changes. Frozen budget versions keep their frozen rates, converted at each year's rate, and manual rates entered for the former currency stop applying until you choose it again. Plan this change carefully to avoid confusion during active reporting periods.

**Q: Can I set different reporting currencies for different companies?**
A: No. The reporting currency is tenant-wide. All companies, reports, and totals use the same reporting currency. Individual lines store their own currency, but conversions always target the tenant's reporting currency.

**Q: Why don't I see rates for a specific currency?**
A: The data source (World Bank or ExchangeRate-API) may not publish that currency. Check the ISO code is correct and commonly published. If needed, limit Allowed Currencies to codes with reliable data coverage.

**Q: How often do FX rates refresh automatically?**
A: Every 30 days, when any user logs in, the system refreshes rates for Y-1, Y, and Y+1. A year that lacks the rate of a currency in use is also fetched as soon as a list, a report or the contracts page needs it, and when you open this page. You can also trigger a refresh at any time with **Refresh rates**.

**Q: Do FX rate changes affect my stored data?**
A: No. Exchange rates only affect **conversion and display**. Each OPEX and CAPEX line stores its own currency and amounts, which never change when rates update. Only the displayed converted values in reports and lists change.

**Q: Can I import historical rates manually?**
A: Importing rates from a file is not available. You can enter a manual rate for each currency and year on this page (see [Manual rates](#manual-rates)). A manual rate replaces the automatic rate until you remove it.

**Q: What if I need to use a currency not in the allowed list?**
A: Either add it to Allowed Currencies or empty the list with its clear button (which allows all currencies). Adding a currency fetches its rates of the current year; run **Refresh rates** for the other years.

**Q: Are forward estimates for future years accurate?**
A: Forward estimates reuse the current year's rate and should be treated as **planning assumptions**, not forecasts. Review them as future years approach and rates become available from official sources.
