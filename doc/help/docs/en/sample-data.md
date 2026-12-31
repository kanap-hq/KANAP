# Sample data

Use the Sample data page to explore Kadratis with a ready-made set of data. It fills an empty workspace with Fromage & Co, a fictional cheese maker, so you can see budgets, applications, contracts and projects working together before you enter your own. When you are done exploring, one action erases everything and puts the workspace back in its starting state.

## Where to find it

- Module: **Administration** › **Sample data**
- Route: `/admin/sample-data`
- Who can use it: users with the **Administrator** role. A module permission level, even `admin`, does not give access.
- Available in cloud workspaces only. Installations on your own servers do not have this page.

The page is not available on the platform host. It always acts on the workspace you are signed in to.

## What the sample set contains

The set describes Fromage & Co, a fictional cheese maker:

- **4 companies** in France, the Netherlands, Italy and the United States
- **19 fictional users**, who cannot sign in and receive no e-mail
- **Applications and their landscape**: 54 applications with their deployments, 19 interfaces covering every type, 16 connections and the network of each site. Some interfaces reach partners: the bank, the carrier, the distributors, the payroll provider
- **Ends of support with a plan**: five systems at or near the end of their support, each tied to the project that deals with it. Some of these projects end after that date, and the report says so
- **The software of three servers**: twenty installations read from an inventory file. A few have known vulnerabilities, and four programs wait for your decision
- **Contracts, the budget of the current year, projects and tasks**
- **A year of planned work**: about twenty projects with their teams, some with phases and milestones. The set also holds the skills and availability of fifteen contributors, six months of recorded time and two saved versions of the roadmap
- **Budget lines classified on the [recommended dimensions](analytics.md#recommended-dimensions)**: every line has a cost pool and an IT tower, CAPEX lines and build lines have a purpose, and CAPEX lines have a priority. The set also adds **Recurrence**, **Business domain** and **Budget reference**, with their values, in the workspace's language

Open the [Costs](portfolio-projects.md#costs) tab of the Workday project to compare its frozen budget with six months of recorded time and the forecast cost at completion. The training cost was added after the budget was frozen.

Dates follow the current year, so the budget always looks up to date. Projects, requests and their tasks are dated from the day of the load, so the roadmap always has a story to tell. Teams are busy at 80 to 90% over the coming three months. Three projects run late, and the roadmap names the person each one waits for. Two deadlines cannot be met, and one request would push two other projects back. Loading takes about a minute.

The set loads in the workspace's language: English, French, German or Spanish (English for any other language). Titles, descriptions, task labels, incidents and documents are translated. Asset types added by the set are named in that language. The names of companies, people, suppliers and applications stay as they are, and a few local names of the French, Dutch and Italian companies keep their own language. After an erase, a new load comes in the same language.

The fictional users have no password and no access. They exist so that owners, assignees and project teams look realistic. Kadratis sends them no e-mail, and the erase step removes them.

## Load the sample data

Sample data loads into an empty workspace only. A workspace counts as empty when it holds none of the following:

- business data such as applications, assets, contracts, budget lines, projects, requests or tasks
- master data beyond what a new workspace starts with: extra companies, suppliers, contacts, departments, cost centers or locations
- configuration you added: a chart of accounts of your own, analytics categories, portfolio classification, extra working-day calendars, integrations or AI agents
- documents outside the templates library

What a new workspace creates for you (its first company, the default chart of accounts, the calendar for its country and the recommended dimensions) does not count.

**To load the set**:

1. Open **Administration** › **Sample data**.
2. Click **Load sample data**.
3. Read the summary in the dialog and confirm with **Load sample data**.

The page follows the load step by step (for example "Step 4 of 21: charts of accounts") and the status changes to **Loaded** when it finishes. The status strip then shows when the data was loaded and by whom. Everything you see in Kadratis refreshes with the new data.

**If a load is not possible**, the page shows no **Load sample data** button. It says why:

- the workspace already holds data. The page then lists each kind of object that stands in the way, with how many there are and a link to its list, for example **Applications (4)**, **Suppliers (1)**. Remove them to load the sample data, or keep working without it. During the trial, you can also erase the workspace (see below).
- the subscription is frozen
- the trial has ended

The home banner stays hidden in those cases. Erasing loaded sample data remains possible on a frozen workspace (see below).

**If the load fails**, Kadratis puts the workspace back in its starting state by itself. The status shows **Load failed** with the date, and the page gives the reason. Click **Try again** to start another load.

!!! warning "Wait for the load to finish"
    While a load is running, anything created in the workspace is erased if the load fails. Hold off on real work until the status shows **Loaded**.

## The home banner

While the workspace is empty and sample data has never been loaded, Administrators see one line at the top of the home page: "Discover Kadratis with sample data."

- **Load** opens the same dialog as the page.
- **Hide** removes the line for good, for every Administrator of the workspace. The page under **Administration** › **Sample data** stays available.
- While the sample data is about to load, the line says so and shows a progress indicator.
- While a load runs, the line shows the current step.
- If a load fails, the line gives the reason and offers **Try again**.

The line disappears as soon as the workspace holds data. It does not come back after you erase the workspace. To load the set again, use **Administration** › **Sample data**.

## Erase everything and start over

The page offers **Erase everything and start over** in two cases:

- Sample data is loaded, or a load failed and could not restore the starting state. This works with any subscription, including a frozen one or an expired trial.
- During the trial, the workspace holds data of its own and no sample data. Once the trial is over (subscribed or expired), such a workspace can no longer be erased: the page only lists what stands in the way.

Once erased, the workspace is empty and the page offers **Load sample data**.

**This action cannot be undone.** All the content of the workspace is erased, whether it came from the sample set or from your own work, and the workspace returns to its starting state.

**What is erased**:

- every record: applications, contracts, budget, projects, requests, tasks, documents, master data and so on
- uploaded files and attachments
- the sample users

**What is kept**:

- real user accounts and their roles
- the subscription
- the name, address and logo of the workspace
- the single sign-on connection
- AI settings
- the audit log

**What goes back to defaults**: settings saved on the workspace, namely currencies, budget columns and the classification catalog. Project day rates are also deleted, including any you entered before loading the sample data.

**To erase**:

1. Click **Erase everything and start over**.
2. The dialog lists what is kept. If you created items since the sample data was loaded, it also gives their number (for example "12 items created since the sample data was loaded will also be erased"). Those items are erased with the rest.
3. Type the name of the workspace, as shown in the dialog, in the **Workspace name** field. Capitals and spaces around the name do not matter.
4. Click **Erase everything**. The button stays disabled until the name matches.

Erasing takes a few seconds. The status shows **Erasing**, then **Not loaded**. During those seconds Kadratis refuses changes from every user of the workspace, and an error says to try again in a moment. Reading keeps working.

If the erase fails, the page shows "The content of the workspace could not be erased. Nothing was changed." Nothing is lost, and you can try again.

When the workspace is erased, every Administrator receives an e-mail that says who erased it and when. The audit log keeps a record of the operation.

After erasing, the workspace is as new, and you can load the sample data again from the page or start entering your own data. The home banner does not return.

## Tips

- **Explore, then clean up**: load the sample data to learn the product or to prepare a demonstration, then erase it before you enter real data. Mixing both makes the erase step remove your own entries.
- **Check the count before you erase**: the number of items created since the load tells you whether anyone has started real work in the workspace.
- **One person at a time**: only one load or erase can run on a workspace at a time. If another Administrator started one, the page shows its progress.
- **Real users are safe**: erasing keeps every real account, so nobody loses access to the workspace.
