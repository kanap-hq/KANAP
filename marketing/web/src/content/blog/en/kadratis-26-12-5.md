---
title: "Kadratis 26.12.5: ending the year on a high note"
description: "The last release of 2026 imports your server inventory from a file, GLPI or Netbox, and turns it into the list of security updates to make. The knowledge module has been redesigned, tasks, requests and projects can be linked to announced ends of support, and Kadratis now supports SSO through OpenID Connect."
date: 2026-12-31
topic: release
features: [it-landscape, knowledge, ai]
author: Friedrich
authorRole: Founder, CIO
draft: true
translationKey: kadratis-26-12-5
---

26.12.5 is the last release of the year, and it brings a lot that is new:

- The inventory of your servers and their software can be imported from a file, from GLPI or from Netbox.
- The Vulnerabilities page tells you, in concrete terms, which updates to make.
- The Knowledge module has a new visual design and handles collaboration on the same document better.
- The end of support report shows you the servers and applications affected, and lets you link tasks, requests or projects to them.
- Your teams sign in with Keycloak or any other OpenID Connect server, in the cloud or on-premise.

## Inventory import

![The inventory import: the questions that remain, then what will change.](/screenshots/blog/inventory-import-review-2026-12-31.png)

A map of your IT landscape goes out of date as soon as you stop maintaining it by hand. Yet the information already exists, in GLPI, in Netbox or in the export of an inventory tool.

**A staging area for the import.** Kadratis reads the source and recognizes the servers and software it already has. **Your input** lets you decide on the rest, by answering simple questions. **What will change** shows everything that is ready to be imported or updated. Nothing is written until you click **Update Kadratis**.

**Kad answers the simple questions.** When the assistant is turned on, the AI agent goes through the questions after each import, settles those whose answer is certain and explains why. You can correct any of its answers. When in doubt, it makes a suggestion.

**What you entered stays.** When the inventory contradicts a value someone entered, Kadratis shows both and asks you which one to keep. When GLPI and Netbox know the same server, the two sources complement each other: Netbox gives its name, its site and its rack; GLPI gives its operating system and its software.

**Day-to-day updates run on their own.** Once automatic update is turned on, GLPI is read again every 6 hours and the servers already imported stay up to date. New servers and differences always wait for your input.

**A place for utilities.** What should you do with 7-Zip, agents, browsers and other administration tools? To keep them from cluttering the list of technologies and applications, these programs now have their own list, **Utilities**. You can choose whether or not to follow their vulnerabilities.

See the [Inventory import](https://doc.kadratis.com/inventory-import/) page of the manual.

## Vulnerabilities: the updates to make, in order

![The “To update” tab: the version to install, the servers and the applications concerned.](/screenshots/blog/vulnerabilities-updates-2026-12-31.png)

With the inventory, Kadratis knows the precise version numbers of each application package and each operating system. The Vulnerabilities page therefore now opens on the updates to make, and no longer on a list of vulnerabilities. The most urgent come first: those that concern a vulnerability already exploited, then those that affect your most critical applications.

Kadratis also examines the packages of Linux servers and containers. A new source, published by Kadratis, adds the fixes that vendors announce and that public databases do not always give.

The article [Vulnerability management: how Kadratis helps you](/blog/vulnerability-management-updates-to-make) explains how it all works.

## End of support: what is planned, what is missing

![The End of support report: the “Handled by” column says what is planned for each deadline.](/screenshots/blog/end-of-support-handled-by-2026-12-31.png)

Knowing that PostgreSQL 14 is reaching its end of support is one thing. Knowing whether someone is dealing with it is another.

**Each deadline shows what deals with it.** In the **Handled by** column, attach a project, a request or a task, or create one from the row: the name, the date, the servers and the applications are already filled in. When a request is converted into a project, the report follows the project.

**Gaps are visible.** **Nothing planned** marks a deadline nobody is dealing with, **Ends too late** a project that finishes after the end of support, and **Servers not covered** the servers that were forgotten. These are also filters, to prepare a committee meeting.

See the [End of support](https://doc.kadratis.com/end-of-support/) page of the manual.

## Knowledge: write, then publish

![A published document being edited: readers keep the published text.](/screenshots/blog/knowledge-unpublished-changes-2026-12-31.png)

Correcting a procedure sometimes takes several days. In the meantime, the operations team must still be able to read the approved version.

**The draft stays beside the published text.** Your changes to a published document are saved without readers seeing them. **Publish** puts them online and adds a version; **Go back to the published text** removes them. AI agents follow the same rule: they rely on the published text.

**You write straight away.** Click in the text and type: there is no Edit button any more, and saving is automatic.

**You request a review at the right time.** When you request a review, you choose the reviewers and the approvers. Approval publishes the document.

**A single search.** The search field covers every library you can read, and the tree of libraries and folders stays displayed on the left.

See the [Knowledge](https://doc.kadratis.com/knowledge/) page of the manual.

## Signing in with Keycloak or OpenID Connect

Kadratis already accepted sign-in with Microsoft Entra ID. It now accepts Keycloak and other OpenID Connect servers, in the cloud and on-premise.

Setup and testing are done on screen, in **Administration > Authentication**. An existing account is linked by its email address, after confirmation, and a new account has no rights until an administrator gives it a role. Roles are managed in Kadratis: the groups of your server are not read.

The [OpenID Connect SSO](https://doc.kadratis.com/on-premise/sso-openid-connect/) guide takes you from creating the client in Keycloak to the first sign-in.

## Other improvements

- **Records.** A record opens on the last tab you used for that type of record.
- **Amounts and dates.** You enter an amount the way it is written in your language, and inconsistent dates are refused.
- **Impact of an asset.** The analysis also shows the connections and interfaces that stop with it.
- **Chargeback.** Companies that pay without consuming now appear, and the net amounts add up to zero.
- **IT Landscape menu.** The pages have been reorganized more logically, with a new **Security and risks** group.

## Upgrading

On the hosted service, you are already on 26.12.5. The vulnerabilities that the first import brings up do not send any email.

If you host Kadratis:

- First finish the document reviews in progress. A review opened before the upgrade, then rejected, cancelled or finished without an approver, returns the document to the Draft status. Then take a backup; migrations run automatically at startup.
- Vulnerabilities stay off until you turn them on in [External feeds](https://doc.kadratis.com/external-feeds/). That page also lists the addresses to open on your firewall, or the mirrors to enter.
- OpenID Connect sign-in requires `SETTINGS_ENCRYPTION_SECRET` in the configuration file.

Read the on-premise section of the [release notes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5), then follow the procedure in the [operations guide](https://doc.kadratis.com/on-premise/operations/#upgrade-procedure).

## Following new releases

- **On GitHub**: watch the repository and choose “Releases” to be notified of each version.
- **On the blog**: subscribe to the [RSS feed](/blog/rss.xml).
- **On the site**: the [changelog](/changelog) lists every release article.

[Technical details and full list of changes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.5)
