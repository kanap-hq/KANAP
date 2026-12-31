# Vulnerabilities

The Vulnerabilities page shows the published vulnerabilities (CVE) that concern the versions of the software you use, and what they reach: the servers that carry a concerned version and the applications that use it. It says what to update first. You review each vulnerability and record what you did about it. The software is your [technologies](technologies.md), your [utilities](utilities.md) and the [tracked software](applications.md#tracked-software) of your applications.

Open it from **IT Landscape > Vulnerabilities**, in the **Security and risks** group. You need `infrastructure:reader` to view it and `infrastructure:member` to change a state. The application counts and lists appear only if you can also read applications.

## Availability

Vulnerabilities are followed by default in the cloud. On an on-premise installation they are off until your administrator turns them on in [External feeds](external-feeds.md), and the server must then reach the NVD (the US National Vulnerability Database) and the CVE.org list, or a mirror of each. The same switch also reads three exploitation sources, or a mirror of each: the CISA catalog, ENISA's European vulnerability database and the daily EPSS scores. The fixes announced by vendors, a public file signed by Kadratis, have their own switch (see [External feeds](external-feeds.md#vendor-fixes)). While they are off, Kadratis shows none of it: no page, no column in the technologies, assets and applications lists, no tab, section or badge on a record, no dashboard tile, no notification setting and no email. Kad does not answer about vulnerabilities either.

## How Kadratis finds them { #how-kanap-finds-them }

Kadratis reads three sources every 6 hours and compares them with your technologies:

- **The NVD**: the vulnerabilities analysed by the US National Vulnerability Database. The NVD does not analyse every vulnerability. Many stay without a product identifier for a long time, and some never get one.
- **The CVE.org list**: the records that publishers write themselves for their own products. A vulnerability its publisher has published appears even when the NVD has not analysed it.
- **The fixes announced by vendors (Kadratis)**: the NVD and CVE.org do not always say which version fixes a vulnerability. The vendor often says it in its release notes. A public file signed by Kadratis gathers these fixes, with the page and the passage that announce them. It covers some products only, and serves the technologies that come from the catalog. A missing entry says nothing: your version may be concerned or not.

The CVE.org records are used under the [terms of use of the CVE program](https://www.cve.org/Legal/TermsOfUse).

Each technology is compared as follows:

- **Products**: a technology is compared through its CPE product identifiers and its CVE.org names (see [Technologies](technologies.md#vulnerability-identifiers)). The CPE identifiers also match the CVE.org records that carry them, as Red Hat's do. For a technology with neither, nothing is looked up: the technologies list shows **No identifier**. The catalog's operating systems have CPE identifiers too. Red Hat Enterprise Linux also gets the vulnerabilities Red Hat files under its application streams (AppStream). Retired technologies are left out.
- **CVE.org names**: the publisher and product names as the publisher writes them in its records, for example publisher `SAP_SE` and product `SAP HANA Database`. The comparison ignores case and punctuation, and otherwise needs the exact name. A close name does not match, so each variant of a product is declared on its own. SQL Server is easier: the name of one cumulative update covers those of all the updates of the same release. A name can carry a version: it then applies only to the versions of the technology whose label starts with that version, for example `2019` for `Windows Server 2019`. When a label starts with several of them, only the longest counts: `2012 R2` carries `2012` and `2012 R2`, and gets the name of `2012 R2` only.
- **Versions**: only the versions in use count: installed on a server in service, or used by an application in service. The published vulnerabilities of the other versions show on the technology only, for information (see [Technologies](technologies.md#vulnerabilities)).
- **Version numbers**: versions compare on their numbers, part by part. `2016 SP3` counts as 2016 and `19c` as 19. When the publisher also numbers a build, a patch or a hotfix, that number is compared too: `14.1-73.56` comes before `14.1-73.57`. A version with fewer than three numbers stands for its whole branch: `9.0` covers every `9.0.x`. A version Kadratis cannot compare, such as a label without a number, counts as concerned.
- **Versions in publisher records**: the same rules apply to the versions a CVE.org record lists. A version Kadratis cannot compare with the publisher's counts as concerned, and its **Match** column says **To confirm**. This happens when your version is named by a year and the publisher numbers its components, for example `2021` against `106`. Check the publisher's record to decide whether your version is concerned.
- **Linux distributions only**: the NVD sometimes gives a vulnerability of a software for some Linux distributions only, without saying which versions are concerned. The flaw may then be in the packages of these distributions alone. When the description of the vulnerability says so, a server known to run another distribution, or a later release than those named, is not concerned. Debian and Ubuntu count as one family, as do Red Hat Enterprise Linux and its relatives. Otherwise, the row is **To confirm**, and the side panel names them, for example "To confirm since 27 Dec 26: the NVD limits it to Debian 9, 10, 11 · Ubuntu 20.04, 21.10". When another source gives the versions, that source decides.
- **Windows only**: some vulnerabilities of a software exist on Windows alone, such as CVE-2022-3734 of Redis. When the NVD and the description of the vulnerability both say so, a server known to run another system is not concerned.
- **Java and the other Oracle products**: for each branch, Oracle's advisories name only the last version it supports, for example `21.0.12.1` for Java 21. An older Java of the same branch counts as concerned, whoever publishes it: Oracle, Eclipse Temurin, Amazon Corretto and others. `8u402` and `1.8.0_402` are read as the same number. For the other Oracle products, such as WebLogic Server or VirtualBox, an older version of the same branch is **To confirm**: check Oracle's advisory. A later version is not concerned.
- **Operating systems**: Red Hat Enterprise Linux, Debian, Oracle Linux, AlmaLinux, Rocky Linux, SUSE Linux Enterprise Server and CentOS compare on their major version, and Ubuntu on its year and month, as the NVD publishes them: `9.4` gets the vulnerabilities of `9`, and `22.04.3 LTS` those of `22.04`. IBM AIX, IBM i and Oracle Solaris compare on their first two numbers: `7.3.2` gets the vulnerabilities of `7.3`. Without an [exact version](#exact-version), Windows Server compares on its year only: a `2019` version is concerned by every vulnerability of Windows Server 2019, including those an update already fixed. With one, such as `10.0.17763.5329`, Kadratis takes the installed updates into account. 2012 and 2012 R2 are told apart by their label, as are 2008 and 2008 R2.
- **Unknown version**: a server or an application that names no version is potentially concerned by the vulnerabilities that affect at least one of the versions recorded on the technology. When the technology has no version, every vulnerability of the product counts. The row shows **Not recorded** in the **Version** column.
- **Linux distributions**: a distribution publishes its vulnerabilities per package. When the inventory of a server lists its packages, Kadratis compares each one with what the distribution publishes (see [Linux packages](#linux-packages)). Without that list, Kadratis sees only the vulnerabilities that the publisher assigns to a version of the distribution. To know whether such a server is exposed, check the package in the distributor's security tracker: the technology links to it, under its versions table (see [Technologies](technologies.md#versions-from-the-catalog)).

Some vulnerabilities only apply when two products run together, for example Tomcat on Windows. Kadratis shows them for the vulnerable product alone, so one may appear for an installation it does not affect. Mark it **Not affected**.

The NVD and CVE.org sometimes disagree on a version. Kadratis then compares what each one says of the version's own branch, for example 13.2 for version 13.2.9:

- **One source shows that your version has the fix**: that source decides, and the version is ruled out. For example, the NVD lists every version of a product, and CVE.org says that the 13.2 branch is fixed from 13.2.9. Your 13.2.9 is ruled out. A list of separate versions, or a fix published for another branch, is not enough to rule a version out.
- **The other source gives limits for that branch too, and still includes your version**: the row stays, and its **Match** column says **Sources disagree**. It counts like any other row. Compare the two readings in the [side panel](#reviewing-a-vulnerability), then set the state.
- **No source shows a fix for your version**: one source that matches it is enough to keep the row.
- **Older Windows Server and SQL Server vulnerabilities**: until early 2021, Microsoft did not publish the build that fixes each vulnerability. Its updates are cumulative, so Kadratis rules the vulnerability out when the installed build reaches that of an update published at least 12 months later, except for the few that need a setting or a separate update. The same rule applies when only the NVD names a Windows Server version, without a build. SQL Server 2016 to 2022 follows it too. What remains in doubt stays **To confirm**: those exceptions, and the vulnerabilities of 2012 and 2012 R2 published before October 2016, when their updates became cumulative.

The fixes announced by vendors add rows or make them clearer. On their own, they do not remove a row that the NVD or CVE.org keeps: when the vendor says that your version has the fix and another source still includes it, the row stays, and its **Match** column says "To confirm: the sources disagree".

A vendor may announce no fix for the branch of your version, only for later ones. Your version is then older than the first fix, or between two fixes. When no other source settles it, the row says "To confirm: version not comparable", and the side panel names the first fixed version above yours.

The **Source** column of the list says which sources matched it. When the NVD has not scored a vulnerability yet, Kadratis shows the score and the severity of the publisher's record. A vulnerability that CVE.org or the NVD rejects no longer matches.

Changes count at once. When you add a technology or a CPE product identifier, Kadratis searches the NVD for that product right away; the technology's **Vulnerabilities** section says "Searching for vulnerabilities…" until the search ends. When the search could not be completed, or when nothing was looked up, the section says why. When a CVE.org name, a version, a server or an application of a technology changes, Kadratis matches the technology again as soon as the change is saved. **Refresh**, in the technology's **Vulnerabilities** section, does the same by hand.

### Linux packages { #linux-packages }

A distribution fixes its packages without changing the publisher's number: `openssl 3.0.13-0ubuntu3.18` holds fixes that OpenSSL 3.0.13 does not have. When an [inventory](inventory-import.md) lists the packages of a server, Kadratis compares each version with the distribution's own advisories. A vulnerability the installed package already fixes does not count. An administrator can turn this source off on the [External feeds](external-feeds.md#linux-packages) page: the packages are then no longer examined, and the record of the server or of the application says so.

- **Distributions read**: Ubuntu 18.04 to 26.04 (long-term support versions), Debian 11 to 13, Red Hat Enterprise Linux and AlmaLinux 8 to 10, SUSE Linux Enterprise Server (and SLES for SAP) 15 SP6 and SP7, Alpine Linux 3.18 to 3.25. On another distribution, the packages are not examined and the record of the server or of the application says so. A distribution publishes little or nothing for a version past its end of support: a low number there does not mean that the server is safe.
- **SUSE Linux Enterprise Server 16**: not examined. The public advisories Kadratis reads (OSV.dev) do not have every update SUSE publishes for it, and a server would be said up to date by mistake. Its record gives this reason.
- **What it replaces**: on a server whose packages are examined, they take the place of the vulnerabilities of its operating system and of the technologies the distribution installed. A vulnerability found both ways counts once. A server without a complete list of packages keeps the comparison described above.
- **Kernel**: only the running kernel is examined, not the older ones still installed. When the inventory does not say which one runs, the newest one installed is examined and its vulnerabilities are **to confirm**. When the kernel is not examined, the record says why. For example, the inventory does not list its package, or its advisories are still to be read. The severity of its vulnerabilities comes mostly from the NVD. Kadratis reads the NVD for the kernel once a server has a kernel that is examined. After a first inventory, the severity arrives with the next reading, within 6 hours.
- **Newer kernels of Ubuntu**: Ubuntu replaces its newer kernels (HWE, AWS, Azure and so on) series by series, and stops fixing the previous one. The vulnerabilities of a replaced series then ask for the latest series of the same kind: `7.0.0-56.56~24.04.1` for a `6.14` kernel on Ubuntu 24.04. The kernel Ubuntu shipped the version with (`6.8` on 24.04) keeps its own fixes.
- **Restart**: when the fixed kernel, or a later one, is already installed and does not run yet, the line says **Restart**.
- **Ubuntu Pro**: some fixes are published for Ubuntu Pro subscribers only. They are counted apart, with the version that brings them.
- **SUSE LTSS**: once the general support of a service pack ends (December 2025 for 15 SP6), SUSE fixes it for Long Term Service Pack Support (LTSS) subscribers only. These fixes are counted apart in the same way. SLES for SAP still receives them, so they count there as any other update.
- **SUSE service packs**: the modules of a service pack are read together. A package left from an older service pack is compared with the fixes of that service pack. The client tools of SUSE Manager and SUSE Multi-Linux Manager, such as `venv-salt-minion`, are read for every service pack. What a live patch fixes on the running kernel no longer counts.
- **What SUSE leaves out**: a few fixes come in updates that OSV.dev does not have. A package that lacks only one of them, most often a package left from an older service pack, shows no line. Run `zypper list-updates` on the server to be sure that nothing is missing. The other way round, SUSE sometimes names a vulnerability again in a later update of the same package. Kadratis then asks for the later version, as the lists of SUSE do in most cases, even when an earlier update had already fixed it.
- **No published fix, or not assessed yet**: the known vulnerabilities for which the distribution has published no fix are a number on the record of the server. It includes those the distribution has not assessed yet. There is nothing to install for them. Red Hat, AlmaLinux, SUSE, Alpine and Debian 11 publish only the vulnerabilities they fixed, so this number is not known there. On AlmaLinux, the number under **Closed** can be a little low, as its advisories name fewer vulnerabilities than Red Hat's. The versions to move to are right. On Alpine, the advisories Kadratis reads lack 0.2% to 0.6% of the fixes the distribution lists itself.
- **Not recognised**: a package from another repository, such as SUSE Package Hub or openSUSE, or built on site, is not examined. The record of the server gives the number and the names. On SUSE, the same goes for a package older than a fix that SUSE published only for a product Kadratis does not read, such as a package left from SUSE Linux Enterprise Server 12.
- **To confirm**: Kadratis does not decide when the inventory leaves a doubt, for example when Red Hat publishes the software in several modules, or fixed it for its extended support only. Hover over the number to read the reason. When no version to move to is known either, the line says **To confirm** in place of the version.

### Containers { #containers }

The containers of an application are examined the same way, from the list of their components. In the **Vulnerabilities** tab of the application, under **Containers**, **Add a CycloneDX file** takes the file of one image or of several, in CycloneDX format (JSON). Most image scanners write it, for example:

```bash
syft nginx:1.27-alpine -o cyclonedx-json=nginx.cdx.json
trivy image --format cyclonedx --output nginx.cdx.json nginx:1.27-alpine
```

- **What is examined**: the packages of the Linux distribution of the image. The other components (npm, PyPI, Maven and so on) are not: their number shows on the line of the container. An image without the base library of its distribution, such as one that holds a single program, is not examined, and its line says so. Neither is an image whose file lists more than 20 versions of one package: one image never holds that many, and its line counts the versions left out. The development branch of Alpine (`edge`) is not examined either.
- **Two files of one image**: when the application already has a container of the same image, whatever its tag, Kadratis names the one the file would replace, with its date. It is the one with the same tag, or the one whose tag begins the same, such as `15` for `15.10`. You choose **Replace** or **Keep both**. When the tags have nothing in common, such as `15` and `16`, **Keep both** is the proposed answer. Vulnerabilities that the new image fixed leave the application as soon as it is examined.
- **Every day**: Kadratis keeps the list of packages and compares it with the new advisories, without another file. The file itself is not kept.
- **Where they count**: on the application, once, even when one of its servers has the same vulnerability. In **To update**, a package names the applications whose containers have it.
- **Limits**: 20 MB and 50,000 components per file, 200 containers per application. SPDX files and the XML format are refused.

### Sources of the packages

The comparison runs on your Kadratis server: it downloads what the distributions publish, and the list of your packages is sent nowhere. Kadratis sends no email about the vulnerabilities of packages.

Sources: Ubuntu security notices, Canonical, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Debian security tracker and Red Hat security advisories, through [OSV.dev](https://osv.dev), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). AlmaLinux errata, MIT license. SUSE security updates, through OSV.dev, CC BY 4.0. Alpine security tracker, through OSV.dev, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Kadratis keeps, for each package, the versions that fix each vulnerability.

### Exact version { #exact-version }

A server or an application can record the exact version installed, for example 13.2.9 on version 13.2 (see [Technologies](technologies.md#exact-version)). Kadratis then compares that number:

- **Fixed vulnerabilities**: a vulnerability fixed in 13.2.9 no longer counts for the server that runs 13.2.9. It still counts for a server on 13.2.1, and for a server on 13.2 without an exact version.
- **The row**: it stays while one server or application is concerned. Its counts, its filters and its side panel leave the others out. When no server and no application is concerned any more, the row says **Ruled out** or **No longer matches**.
- **Unclear cases**: the NVD sometimes names the updates of a version in another way, such as Update 3c of ESXi 8.0. When no source shows a fix for your number, the row stays and says "To confirm: version not comparable".
- **Other ways to write a number**: an inventory reads Python on Windows as `3.12.3150.0`, which Kadratis compares as 3.12.3. A Windows build can be entered as `20348.6019`: Kadratis compares it as `10.0.20348.6019`.
- **Linux distributions, IBM AIX, IBM i and Oracle Solaris**: an exact version changes nothing, as their publishers deliver fixes without changing this number.

### Exact number unknown { #exact-number-unknown }

A version such as 23.4 can hide several exact numbers. When a vulnerability is fixed in 23.4.88 and a server only says 23.4, the fix may already be there. The row then says **Exact number unknown** in the **Match** column. A question mark beside the version names the servers and applications to check.

- **What to do**: enter the exact number on the server or the application. Kadratis then knows whether the vulnerability still concerns it.
- **Until then**: the row stays open and counted.
- **On the records**: a question mark beside the version says how many vulnerabilities may already be fixed. Click the version to go where you enter its number.
- **In To update**: a question mark follows **Installed**. Click the line, then **Enter the number** in the side panel.
- **Two records of the same version with different counts**: one of them often has its exact number, and the other does not.

The mark does not show when no version is recorded, when the fix is in another branch, or for Linux distributions, IBM AIX, IBM i and Oracle Solaris.

## Alerts

Each technology and each version is in the vulnerability alerts or out of them. You choose on the technology, in its versions table: the **Include in vulnerability alerts** switch sets the technology, and the **Alerts** column holds a switch per version. See [Vulnerability alerts](technologies.md#vulnerability-alerts). A version follows the setting of its technology unless it has its own. A server or an application that names no version follows the technology. A [utility](utilities.md#alerts) has the same switches on its record. An application has one switch, for its [tracked software](applications.md#tracked-software).

Three kinds of software are out of the alerts by default:

- **Operating systems**: without the exact version of a server, an operating system would raise a very large number of vulnerabilities. The [servers whose exact version is known](#known-servers) can count all the same. The CVE.org list adds many more: the publishers of operating systems list the whole version as concerned.
- **Cloud services run by a provider**: a technology hosted in the public cloud or as SaaS, or a catalog entry the provider runs. The provider patches an online service, so its vulnerabilities call for no action on your side. A technology in a private cloud stays in the alerts.
- **Utilities**: the vulnerabilities of common tools are many and rarely urgent. An administrator can include all the utilities in the [IT landscape settings](it-ops-settings.md#vulnerabilities).

You can include them again on their record. To follow a single version of an operating system, for example the one your most exposed servers run, first turn off the switch of the technology, then turn on the one of that version in the **Alerts** column. The other versions stay out of the alerts.

On SUSE Linux Enterprise Server, turning the switch of a base version also turns the switches of its service packs the same way, and a service pack can then be changed on its own.

A version out of the alerts is still matched with the vulnerabilities. It stays in the technology's **Vulnerabilities** section, and its rows stay on this page under the **Alerts** filter. They are left out of everything else:

- This page shows only the rows in the alerts by default.
- The emails announce only the rows in the alerts.
- The **Vulnerabilities to review** columns of the technologies, assets and applications lists count only the rows in the alerts, as do the records, the badges and the dashboard tile.

### Servers whose exact version is known { #known-servers }

By default, the vulnerabilities of an operating system count and go out by email for the servers whose exact version is known, and for these servers only:

- **Which numbers**: the exact version must be complete enough to tell which fixes are installed, and comparable with what the sources publish. Windows Server is in this case, with four numbers: `10.0.17763.5329` tells the installed update, while `10.0.17763` is the same on every Windows Server 2019. Other systems need three. Linux distributions, IBM AIX, IBM i and Oracle Solaris stay out of the alerts.
- **No email for the past**: when a server enters the alerts, the vulnerabilities already found on it show on this page and are not announced.
- **Your choice comes first**: an operating system or a version that someone excluded stays out, with or without an exact version. One that someone included counts for all its servers.

The **Operating systems** setting extends this to every server, or to none. See [IT landscape settings](it-ops-settings.md#vulnerabilities).

## What Kadratis counts { #what-kanap-counts }

A vulnerability reaches a server or an application through direct links only, everywhere: on this page, in the lists, on the records, on the dashboard and in Kad.

- **Server**: the technology and the version are recorded on the server itself. A retired server is not counted.
- **Cluster**: what is recorded on the cluster itself, plus what is recorded on its members in service. A cluster counts the vulnerabilities of its members, in its list column, its badge and its record. Filtering this page on a cluster shows the rows of its members too.
- **Application**: the application declares the technology and the version, or one of its deployment servers has them recorded on itself. An application assigned to a cluster counts the cluster and its members in service. A technology both declared and hosted counts once. A disabled application, or one whose disable date has passed, is not counted. The [tracked software](applications.md#tracked-software) of the application counts too. The utilities installed on its servers, and the software other applications track on them, count on the server only.

The counts per server and per application, in the lists, on the records, on the dashboard and in Kad, follow the same rules:

- **Which vulnerabilities**: those still **To review** whose technology or version is in the alerts. Each vulnerability counts once, even when it concerns several versions. A vulnerability that does not concern the exact version of a server or an application does not count there.
- **Severity**: the NVD's, or the publisher's (CVE.org) when the NVD has not scored the vulnerability yet. **Severe** means critical or high. **Not rated** means that neither has given a severity. This is common for the Linux kernel, mostly on recent vulnerabilities. A filter on **Critical** or **High** leaves them out, and ticking **Not rated** brings them back.
- **Out of service**: a retired server or a disabled application counts nothing. Its cell stays empty.

On a Linux server whose packages are examined, the vulnerabilities of its packages count with the others, on the server, its clusters and its applications (see [Linux packages](#linux-packages)). The packages of a [container](#containers) count on its application.

A virtual machine or a guest does not count the vulnerabilities of its host. A vulnerability of VMware ESXi counts on the ESXi hosts only. Counting through the hosts would put one vulnerability of a hypervisor on almost every server and application of a virtualised estate.

The reach through another asset stays visible, without being counted: in the side panel of a vulnerability, under **Through another asset**, and on the record of an asset, under a closed line **Underlying platform (n)** of its **Vulnerabilities** section. That line holds what only comes from a host, such as the ESXi of the host a virtual machine runs on. See [Assets](assets.md#asset-vulnerabilities).

## The two tabs { #tabs }

**To update** says what to update first (see [What to update first](#to-update)). **Vulnerabilities** lists the vulnerabilities one by one (see [The list](#the-list)). The page opens on **To update**. A link that carries filters, such as those of the emails and the records, opens **Vulnerabilities**. Your filters follow you from one tab to the other.

### Not verified { #not-verified }

A line above the grid counts what Kadratis could not check, for example "Not verified: 14 software products · 12 servers · 5 devices (7 exploited vulnerabilities possible) · 1 container". Hover over a number to read the reasons. Click it for the names. Each name opens the **Vulnerabilities** tab of its record (the page itself for a utility), where you complete it. The name of a device opens its **Operations** tab, where its version is entered. Beside a Linux server or a container, a few words say why it was not examined, for example "no inventory imported": hover over them for the details. The line follows the filters on servers, applications and software. The records of assets and applications show it too, and the dashboard tile gives the numbers. When Kadratis could not read what is not verified, the line says "Not verified: could not be read", and **Retry** reads it again.

| Reason | What to do |
|---|---|
| **Software products without an identifier** | Open the record: its **Vulnerabilities** tab proposes [products with a close name](technologies.md#known-product). You can also add its [identifiers](technologies.md#vulnerability-identifiers) |
| **Software products whose search failed** | Nothing at first: Kadratis tries again at the next reading. If it lasts, see [External feeds](external-feeds.md#state-of-the-readings) |
| **Applications whose tracked software is still to be chosen** | The name and the publisher of the application say which product it is, and nobody has confirmed it. Open the application: its **Vulnerabilities** tab proposes the product, and one click confirms it (see [Tracked software](applications.md#tracked-software)) |
| **Servers without an operating system** | Record the [operating system](assets.md#operating-system) of the server, by hand or through an [inventory](inventory-import.md). Only physical servers and virtual machines in service are counted, clusters excepted |
| **Windows servers without a patch level** | Record the [exact version](#exact-version) with its four numbers, such as `10.0.20348.2000`, by hand or through an [inventory](inventory-import.md) |
| **Linux servers whose packages are not examined** | Import an [inventory](inventory-import.md) that lists all the packages of the server and names its distribution. The reason beside the name says what is missing: "no inventory imported", "no package list in the inventory" or "only some of the packages listed". A distribution "not covered" has nothing to complete (see [Linux packages](#linux-packages)) |
| **Devices without their exact version** | Enter the [exact version](#exact-version) of their system, with at least three numbers. For example, the full number of a firewall whose record only says FortiOS 7.4 |
| **Containers whose packages are not examined** | The reason shows beside the name. Add a new [CycloneDX file](#containers) when the list of packages is incomplete |

The devices listed here run a system other than Windows Server and the Linux distributions, which have their own reasons. IBM AIX, IBM i, Oracle Solaris, FreeBSD and OpenBSD are not listed, as their version number does not say which fixes are installed. The vulnerabilities of these devices stay out of the alerts until the exact version is entered: the line says how many exploited ones are possible. When several devices run the same system, a link such as **Enter the versions of FortiOS** opens the page where you enter them all. These devices only show with the original setting for operating systems (see [Servers whose exact version is known](#known-servers)). A system that someone took out of the alerts is not listed.

Applications developed in house and services run by a provider are not counted there. Neither are the catalog products under whose name nothing is published, nor the applications without tracked software whose name leaves a doubt about the product. The vulnerabilities of Active Directory, for example, are published under Windows Server.

## The list { #the-list }

The vulnerabilities of Linux packages are not in this list. A line above the grid gives the total number of CVE under your filters, packages included, then how many are on Linux packages only. In that line, **See the updates** opens them in **To update**, one line per package.

When you search for a CVE that only Linux packages have, the empty list says so, for example "CVE-2025-39682 affects 5 Linux packages.", and **See the 5 updates** opens them. When you search for software without an identifier, the list says "Kadratis cannot look up anything for this software." and offers a link to identify it.

The list uses the standard grid: one row per technology, version and vulnerability. Actively exploited vulnerabilities come first, then the most severe. A vulnerability that concerns three versions of SQL Server gives three rows, each with its own state. It opens on the rows **To review** that are in the alerts: clear the filter of the **State** column to see the other states.

The information icon beside the title of the page says when Kadratis last read each source, one per line: the NVD, the publishers (CVE.org), the fixes announced by vendors (Kadratis), the exploitation catalogues (CISA KEV, EU KEV, EPSS and EUVD), and the Linux distributions your servers run. Most sources show the day and time of the last read. Kadratis shows when its file was written, and EPSS the day of its scores. A source that is off is left out. A warning shows beside the icon when the last read of a source failed, when a source was never read, or when its data is out of date: more than 3 days without a read, EPSS scores that have not been updated for more than 3 days, more than 14 days for a Linux distribution, or a Kadratis file written more than a day ago. With several warnings, their number shows, and the icon names each source. The dashboard, [External feeds](external-feeds.md#state-of-the-readings) and Kad follow the same rule. A warning also shows when Kadratis could not compare the sources with the software or the Linux packages of your workspace, for example "The last comparison with your software failed". The page then shows the results of the last successful comparison, and the emails that are waiting go out with the next one. The dashboard and Kad report it too. When the state of the sources cannot be read, the page says **State of the sources unavailable**.

**Alerts**, **Published**, **Applications** and **Exploited only** sit above the grid. **Alerts** chooses the rows by their alerts setting: **Included** (the default), **Excluded** or **All**. Under **All**, the rows out of the alerts are greyed. Whatever the choice, the page covers the software linked to your servers and your applications. When no row is in the alerts and some are excluded, the empty list offers **Show the excluded ones**. **Published** keeps the vulnerabilities by their publication date: **All** (the default), **Less than 7 days**, **Less than 30 days**, **Less than 90 days**, **Less than a year** or **More than a year**. The period counts back from today, so a saved or shared link keeps showing the latest ones. **Applications** keeps what your most important applications run on: those at the highest level of business criticality, those **Open to the Internet**, or both. With both checked, an application that is one or the other is kept. The address carries `application_marks=critical,external_facing`. The filter works in **To update** too, covers the applications you may read, and shows only to people who may read applications. **Exploited only** keeps the vulnerabilities listed as actively exploited. The address carries `exploited=1`. **Reset filters** brings the page back to how it opens: the rows **To review**, actively exploited vulnerabilities first, **Alerts** on **Included**, **Published** on every date, **Applications** on **All** and **Exploited only** off. The export and a change of state in bulk follow these four.

**Columns**:

| Column | What it shows |
|---|---|
| **CVE** | The vulnerability's identifier, for example `CVE-2024-1234` |
| **Severity** | **Critical**, **High**, **Medium**, **Low**, **None** or **Not rated**. An alert icon follows the name when CISA or the European Union lists the vulnerability. Its tooltip names the catalogs, and ransomware use when CISA records it. An information icon marks a score released by the publisher: the NVD has not assessed the vulnerability yet |
| **Exploited** | **Yes** or **No**. Hidden by default: the icon in **Severity** shows the same fact |
| **Score** | The CVSS score. Hidden by default |
| **EPSS (%)** | The probability of exploitation within the next 30 days, as a percentage in the language of your screen. For example, 15.3%. The side panel adds the percentile |
| **Summary** | The description of the vulnerability. Hidden by default |
| **Software** | The concerned software, with its reference. The tracked software of an application shows under the name of the application, with "+1" when another application tracks it too |
| **Type** | **Technology**, **Utility** or **Application**. See [The three types](utilities.md#three-types). Hidden by default |
| **Version** | The exact number read by the inventory or entered by hand, for example `2.4.52-1ubuntu4.6`. With several numbers, the cell shows the first one and how many more, `2.4.52-1ubuntu4.6 + 1`: hover to read them. The version of the record, such as `2.4`, shows only where no exact number is known. The filter of the column lists the versions of the records. **Not recorded** when a server or an application uses the technology without naming its version: the row is then potentially concerned |
| **Fixed in** | The version that fixes the vulnerability. **To confirm** when the sources leave a doubt about the row. **Not given** when no source names a fix |
| **Publisher** | The publisher of the software. Hidden by default |
| **Servers** | The first server in service that has this version recorded on itself, then the number of others. Hover to read the names. Clusters and the servers that run inside another one are not counted. See [What Kadratis counts](#what-kanap-counts) |
| **Applications** | The applications that declare this version, or run on a server that has it recorded, the most critical first. The highest criticality shows in orange, and a globe marks an application open to the Internet. Those you cannot view are counted without their name |
| **Source** | The sources that matched the row: **NVD**, **Publisher** (the record the publisher released on CVE.org), **Kadratis** (the fixes announced by vendors), or several of them. Hidden by default |
| **State** | **To review**, **Handled** or **Not affected** |
| **Note** | The note of the row. Hidden by default |
| **Published** | The publication date |
| **Match** | What is not certain about the row: **Sources disagree**, **To confirm** (version not comparable), **Potential** (no version recorded) or **Exact number unknown** (see [Exact number unknown](#exact-number-unknown)). Otherwise, it is empty when the version is in the published range. A row that no longer matches is greyed and says **Ruled out** when a source decided it, or **No longer matches** otherwise, for example when the version is no longer in use. While a source leaves a doubt, a question mark beside the **Version** says why on hover. Hover over the value to read the full reason, who decided and when. The column's filter names each case in full, **Concerned** included |

**Filters**: each column has its own filter under its header. **Servers** and **Applications** list the servers and the applications a vulnerability reaches by direct links: search one by name or reference and tick one or several. Several values keep the rows of any of them, and a filter in both columns keeps the rows that match both. The **Applications** filter needs the right to read applications. **Severity**, **Software**, **Type**, **Version**, **Publisher**, **Source**, **Match**, **State** and **Exploited** offer checkboxes (**Version** offers **Not recorded** too, **Exploited** offers **Yes** and **No**), **Score** a number, **EPSS (%)** a minimum percentage from 0 to 100, **Published** a date, **CVE** and **Summary** a text. **Source** offers **NVD**, **Publisher**, **Kadratis** and **NVD and publisher**: a row that several sources matched stays under each of them, and **NVD and publisher** keeps only the rows both of these matched. Rows still **To review** that no longer match show only when you tick **Ruled out** or **No longer matches** under **Match**. The export and a change of state in bulk follow it, as they follow the other column filters. The search box above the grid matches the CVE identifier, the summary and the name or full reference of the software. It also finds a server or a device by its name, its host name or its full reference (`AST-10`), and an application by its name or its full reference. The page then shows what concerns them, in both tabs and in [Not verified](#not-verified). Applications you cannot view are not searched.

**Sort** by **Exploited**, **Severity**, **Score**, **EPSS (%)**, **Published**, **CVE** or **Software**. **Choose columns** shows or hides columns, and the grid remembers your choice. If you had already changed your columns, they stay as they were: add **Fixed in** there.

**Links**: the page reads its filters from its address, so you can share a filtered view. Reloading the page or going back keeps the filters. `?view=updates` opens **To update** and `?view=list` opens **Vulnerabilities**. `?unverified=software`, `servers`, `devices` or `containers` opens the names behind [Not verified](#not-verified). `?technology=TEC-4` keeps one technology (`UTI-3` one utility), `?kind=utility,application` one or several types, `?version=none` the rows without a recorded version, `?state=all` every state, `?published=30d` the vulnerabilities published within the last 30 days (`7d`, `30d`, `90d`, `1y` or `older1y`, as the **Published** filter), `?period=30` the same through the filter of the **Published** column, `?alerts=excluded` or `?alerts=all` the rows out of the alerts, `?exploited=1` the actively exploited vulnerabilities, `?match=ruled_out` the ruled-out rows. The button of the emails uses `digest` (see [Email notifications](#email-notifications)).

**Asset and application**: `?asset=AST-12` opens the page with the filter of the **Servers** column set on one asset, and `?application=APP-4` with the filter of the **Applications** column set on one application, by direct links (see [What Kadratis counts](#what-kanap-counts)). The lists of assets and applications and their records open the page this way. Clear the column filter to see the other rows. You need to be able to read the application to filter on it.

**In use in the estate**: `?estate=1` keeps the vulnerabilities of the software installed on an asset in service or used by an application in service. The links to the critical CVEs of the dashboard's **Vulnerabilities in your estate** tile open the page with it. A line above the grid shows **In use in the estate · remove**. **remove** clears it.

**Reset filters** also clears these filters, and that of an email. The export and a change of state in bulk follow them.

## What to update first { #to-update }

One update often closes hundreds of vulnerabilities. **To update** is a work plan: each line names a version in place, what to do, and who is exposed. Start with the first line. The lines are in this order:

1. Those with an actively exploited vulnerability.
2. Those that concern an application at the highest criticality of your workspace.
3. Those that concern an application open to the Internet (**External facing** on its record).
4. Those with the most exploited vulnerabilities, then the most critical or high ones.
5. Those whose update closes the most, then those on the most servers.

Each rule separates the lines the previous ones leave equal. There is no score. A line without a fix follows the same order. Only the applications you can view count, so two people can see a different order.

There is one line per technology, version and exact number installed. Two servers on 13.2.1 and 13.2.4 give two lines. The view counts the vulnerabilities **To review** that are in the alerts, as the list does when it opens. The total under the grid counts the lines, for example "Total: 232 rows".

| Column | What it shows |
|---|---|
| **Software or package** | The software or the [package](#packages-of-linux-servers) to update. The filter of the column lists both |
| **Installed** | The version in place, with its [exact number](#exact-version) when it is recorded, for example `13.2.1` or `10.0.20348.2000 (2022)`. **Not recorded** when no version is named |
| **To do** | `13.2.9`: the number to install, in the same version. **Move to 8.2.37**: a number of another version. **After 2.4.71**: the sources name 2.4.71 as the last version affected, so install a later one. **Update the package**: the software was installed from a package, with a number such as `1.24.0-2ubuntu7` (see [Linux packages](#what-to-keep-in-mind)). **Restart**: the fixed kernel is installed and does not run yet. Otherwise, why there is nothing to install, such as **No fix named**. The filter offers **Update**, **Change of version**, **Restart** and **No fix** |
| **Exploited**, **Critical or high** | "5 of 7": the update closes 5 of the 7 to review. A number alone: it closes them all |
| **Servers**, **Applications** | As in [the list](#the-list) |
| **End of support** | The end of support of the version in place |
| **Closed**, **To confirm**, **Left open** | See [Closed, to confirm, left open](#closed-to-confirm-left-open). Hidden by default |

A line above the grid estimates, before anything is installed, what the updates would change, for example "225 exploited. With the updates proposed: 184 would no longer be reported · 8 would remain on part of the estate · 33 would remain to handle or check". It follows your filters, and each vulnerability counts once:

- **Would no longer be reported**: on every line that has it, the update shown under **To do** fixes it, or the version to move to is not concerned.
- **Would remain on part of the estate**: the update fixes it on some lines, and it stays open or to confirm on others.
- **Would remain to handle or check**: no update shown fixes it for certain. Those to confirm on every line are here, and those that only a later version would fix.

Click one of the last two numbers to open **Vulnerabilities** on what it counts: only the rows still open or to confirm. A line above the list names this filter, for example **Would remain on part of the estate · remove**, and **remove** clears it. The back button of your browser returns to the updates.

These numbers leave out what is out of the alerts, such as the utilities and most operating systems by default. When exploited vulnerabilities are found there and nowhere in the alerts, another line gives their number under your filters, for example "Out of the alerts: 47 exploited vulnerabilities". Click it to open them in **Vulnerabilities**, with **Alerts** on **Excluded** and **Exploited only** on. When this number could not be read, the line says "Out of the alerts: could not be read", and **Retry** reads it again.

The list does not hold the vulnerabilities that are on Linux packages only. A line gives their number, for example "33 CVE in all, 12 of them on Linux packages only", and **See them** opens them in a side panel. Each one says where it stays, for example "Left: openssl on SRV-1 + 3", or what is to confirm.

### Packages of Linux servers { #packages-of-linux-servers }

A line can also be a package, with its distribution: `openssl (Ubuntu 24.04)`, installed in `3.0.13-0ubuntu3.4`, to update to `3.0.13-0ubuntu3.18`. It groups every server and container that has this version. The version to move to is the one the distribution publishes, and it closes every vulnerability counted under **Closed**. **Left open** holds the vulnerabilities fixed for Ubuntu Pro or SUSE LTSS subscribers only. When a package has no other fix, the line says **Fixed by Ubuntu Pro only** or **Fixed by SUSE LTSS only**. The side panel names the packages installed from that source. See [Linux packages](#linux-packages).

### How the version is chosen

Kadratis proposes the versions that the NVD, the publishers' records or the vendors' announcements name as fixed. Some sources only name the last version affected. For a technology from the catalog, Kadratis then proposes the latest version published in the same branch, as endoflife.date gives it. When it knows of no later version, the line says **After** the version affected, for example **After 2.4.71**: check with the publisher which later version to install. Kadratis chooses on all the open vulnerabilities of the line, even when a filter shows only some of them:

- **In the version installed first**: the smallest number that closes every vulnerability this version has a fix for. For example, from 13.2.1 to 13.2.9.
- **In a later version otherwise**: when the sources name no fix in the version installed, Kadratis looks at the later versions recorded on the technology whose support has not ended. It takes the one that closes the most, and the nearest one when several close as many. When none of them has a fix, it can propose a later version named by the sources and not recorded on the technology. Check that this version is still supported.
- **No fix named**: neither search found a version. A fix may still exist: check with the publisher.
- **Version not recorded**: record the version on the servers and applications to get a proposal.
- **Version to specify**: the version recorded has no number, for example "Cloud Premium". Enter the number installed. If the publisher hosts the software, take it out of the alerts.
- **Product to specify**: the technology gathers vCenter Server and ESXi, whose version numbers do not follow each other. Link each server to the technology of its own product.

When an update inside the version installed does not close everything, the side panel says what a later version would add, for example "11.0 (11.0.23) would close 2 more". The line above the grid does not count these 2 among those that would no longer be reported.

### Closed, to confirm, left open { #closed-to-confirm-left-open }

- **Closed**: the new version has the fix, or is not among the versions concerned.
- **To confirm**: the sources do not say clearly. They disagree, or they give no limit: a record that lists every version of a product as concerned, without the version that fixes it, stays here. These vulnerabilities are not counted as closed. Check the publisher's advisory. When only the vendor's announcement names the fix and another source still lists the new version, Kadratis proposes that version and leaves the vulnerability here. Those that the update of software installed from a Linux package would fix are here too (see [Linux packages](#what-to-keep-in-mind)).
- **Left open**: a source gives limits, and the new version is still inside them.

Without a version to move to, **To confirm** and **Left open** describe the version in place, and the **Closed** column stays empty.

### The side panel and the filters

Click a line to open its side panel. It says how much the update closes, for example "Closes 5 vulnerabilities of 7", then lists the servers, the applications, then the vulnerabilities under **Closed**, **To confirm** and **Left open**: the first 200 of each, exploited then most severe first. Click a CVE to open its own panel.

Filter **Servers** on one server to see the updates it needs, or **Severity** on **Critical** to see the lines that have critical vulnerabilities and count only those. A filter on the vulnerabilities (severity, exploitation, dates, text, source) changes the lines shown and their numbers. The version to move to stays the same, so a line can close none of the vulnerabilities shown: its update closes only those the filter hides. A line above the grid, **Also filtered by**, names the filters that have no column in this tab, and **remove** clears them. The **State** and **Alerts** filters do not apply here. You change a state in the list or in the panel of a CVE.

**Export** downloads the lines under the filters as a CSV or Excel file, in the same order. The file adds the open vulnerabilities of each line, the later version that would close more, the names of the servers and applications and, for a package, why some vulnerabilities are to confirm.

Once a server is updated, record its new exact version. The vulnerabilities it closed no longer count for this server.

### What to keep in mind

- **Vulnerabilities of the new version**: those known only in the new version are not counted. Once the update is recorded, the page lists them as for any version.
- **Linux packages**: on a server whose packages are examined, the lines already take the distribution's fixes into account (see [Linux packages](#linux-packages)). On another server, a Debian or RPM package may already ship the fix under the distribution's own number, such as `2.4.57-2+deb12u1`. When the installed number is that of a package, the line says **Update the package**: update it from its repository first. The tooltip and the side panel give the version where the publisher fixed it, when one is known. The vulnerabilities it fixes are counted under **To confirm**: the distribution's repository may already have brought the fix, or may not have it yet. The filter of **To do** puts these lines under **Update**. The distribution's security tracker says whether the fix is already installed.
- **Software still being looked up**: when nothing shows and some of the software has not all been looked up, the empty view says how many. While a search is in progress, the line at the bottom of both tabs says for how many software products, and whether it concerns the Linux packages: until it ends, the list and its export are incomplete.

## Changing the state of several rows

With `infrastructure:member`, tick the rows to change. The box in the header selects every row of the filter, including the rows not loaded yet; you can then untick some of them. A banner above the grid says how many rows are selected, and **Clear selection** empties it.

**Change state (n)** then asks for:

- The **State** to set.
- A **Common note**, optional. Without a note, each row keeps its own.

Before you confirm, the window says how many rows the change touches, on how many vulnerabilities. A row found after this count stays as it is. Above 5,000 rows, narrow the filters or select fewer rows.

For example, to mark every unrecorded version of PostgreSQL as not affected: filter **Software** on PostgreSQL and **Version** on **Not recorded**, tick the header box, click **Change state**, choose **Not affected** and write the reason in the note.

## Reviewing a vulnerability

Click a row to open its vulnerability in a side panel. Its header stays in view with the CVE identifier, the severity, the information icon when the score comes from the publisher, and the alert icon when the vulnerability is actively exploited. **Close** (the cross) or Escape closes the panel. The panel covers every technology and version the vulnerability concerns. You see, in this order:

- **Software and versions**: each concerned version, with its **State** and a note. The exact number takes the place of the version. When there are several, a line lists them, for example "Installed: 2.4.58 · 2.4.52 · 2.4 (exact number unknown)". Under each version, the badges of the sources that matched it, and a line that says which source decided, since when, and the version that fixes the vulnerability when the source names it. For example: "Ruled out by CVE.org on 27 Dec 26: fixed in 13.2.9". **Why this row** opens the criteria of each source in plain words, each line starting with its source, for example "NVD: CPE identifier a:apache:tomcat: versions before 9.0.99" or "CVE.org: Apache Software Foundation · Apache Tomcat: versions 9.0.0 to 9.0.98 affected". When two sources disagree, the line under the version names both. For a fix announced by the vendor, **Why this row** gives the fixed version, for example "Kadratis: fixed in 13.2.9", the link **Vendor's announcement** and the passage quoted from that page. When your version is older than the first fix, it says so: "Kadratis: fixed from 13.2.9. Your version, 12.4.1, is older." It is already open when the sources disagree, and shows the reading of each one. When an exact number is missing, the version says **Exact number unknown**: hover it to see on which servers or applications.
- The description, cut at three lines (**See more** shows the rest), the CVSS vector and the reference links (publisher advisories, patches).
- **Sources**: the state of the vulnerability at the NVD (**analyzed**, **awaiting analysis**, **not analyzed**, **rejected**, or **not linked to this product yet**), with a link to its NVD page. When Kadratis has read the publisher's record, a second line gives who released it and when, its last update, and **See on CVE.org**.
- **Exploitation**, when a catalog, an EPSS score or a European identifier is known. See [Exploitation](#exploitation).
- **Servers**: each server that has a concerned version recorded on itself, with the technology and its exact number. Where no number is known, the version shows, followed by "(exact number unknown)" when the number would help to decide. The servers reached through another asset, such as a virtual machine on a host or a cluster through its members, are hidden behind a button, for example **Also show the 4 servers reached through another asset**. They show under their own heading, **Through another asset**, with the asset they are reached through. They are not counted.
- **Applications**: each application that uses a concerned version, listed once per version or exact number with its servers (three at most, then "and 2 more"). An application that declares the technology, or runs on a server that has it recorded, comes first. The others sit behind the same kind of button and are not counted.

When no server or application is directly concerned, the panel says so, and the button still shows the others.

A version out of the alerts is greyed, with its servers and applications. When only some of them are in the alerts, a line above the list says how many, for example "3 servers, 1 in alerts".

Set the state of each version:

| State | Meaning |
|---|---|
| **To review** | Nobody has looked at it yet |
| **Handled** | The version is patched, or a workaround is in place |
| **Not affected** | The vulnerability does not apply to your installation |

When the version is on servers, a line under the state says what it covers, for example "Applies to the 2 servers on 13.2". The note records how, for example "patched on 12 March, change CHG-123". It saves when you leave the field. The audit log keeps who changed a state, and when. You can also ask [Kad](#ask-the-assistant) to change a state.

Kadratis changes a state you chose in one case. A **Handled** row goes back to **To review** when a new exact version becomes concerned after your decision: for example, you patched every server to 13.2.9, then a server arrives on 13.2.1. The side panel says when and for which version, the history keeps the change, the IT owners receive an email about that version, and your note stays. When an [inventory import](inventory-import.md) brings that version, the row goes back to **To review** without an email. A source that changes its data without concerning a new version, or a server you already had that changes version, leaves the row as it is. A **Not affected** row never moves.

When a version no longer matches (you upgraded it, the technology was retired, a source changed its data or rules the version out), its row counts nowhere any more:

- **Still To review, never announced by email and never noted**: the row goes away.
- **Still To review, already announced by email or noted**: the row stays, greyed out, so that you can find out what became of it. The list shows it when you tick **Ruled out** or **No longer matches** in the filter of the **Match** column. The side panel gives the reason.
- **Reviewed**: the row stays, greyed out, with its state.

A row that stayed comes back as it was if the version matches again.

## Exploitation { #exploitation }

A vulnerability is **actively exploited** when the CISA catalog (United States) or the catalog of the European Union lists it, or both. An alert icon sits next to the severity, in the list and in the side panel. Its tooltip names the catalogs that list the vulnerability. When CISA records use in ransomware campaigns, the tooltip says so.

**EPSS** is the probability that the vulnerability will be exploited within the next 30 days. [FIRST](https://www.first.org/epss) computes it every day. The **EPSS (%)** column shows it as a percentage. The side panel adds the percentile of that day when one is published, and the day of the score. The panel names the method: EPSS: FIRST.

The side panel also shows the **EUVD** identifier when the European mapping has one, with the link **See on the European vulnerability database (ENISA)**. ENISA's European vulnerability database is the European catalogue used when reviewing vulnerabilities in the scope of NIS2. The panel names the source: ENISA, European vulnerability database.

The list opens with actively exploited vulnerabilities first, then the most severe. **Exploited only**, above the grid, keeps those rows (`?exploited=1`). **Reset filters** turns it off. The export and a change of state in bulk keep it.

The email to the IT owners announces an exploited vulnerability of any severity, on the versions in the alerts, under the same rules as the others: published within the last 30 days, on a product the technology was already compared on, still to review. A vulnerability already detected that later joins an exploitation catalog is announced once, as now known to be exploited, when it is in the alerts.

## Export

**Export** downloads the vulnerabilities that match the filters as a CSV or Excel file, one line per row of the grid, in its order. The separator of the CSV file and the name of the sheet follow the language of your screen. The column titles and the fixed values are in English in every language. In the Excel file, scores, EPSS and dates are values Excel can sort and filter. Its **Match** column gives `Version in range` (on screen, empty), `Exact number unknown`, `To confirm: the sources disagree` (**Sources disagree**), `Version not comparable` (**To confirm**), `Version unknown` (**Potential**), `Ruled out` or `No longer matches`. Its **State** column gives `To review`, `Handled` or `Not affected`. The **Source** column gives `NVD`, `CVE.org` or `Kadratis`, separated by commas when several sources matched the row. The last three columns are `Type`, `Software of`, which names the applications that track the software, and `Exact versions`, which lists the exact numbers in place. `not recorded elsewhere` ends that list when some servers or applications have none. Above 10,000 vulnerabilities, narrow the filters first.

## Email notifications

After each check, the IT owners of a technology receive one email about its new vulnerabilities still to review, on the versions in the alerts. The email includes a vulnerability from the severity chosen in the [IT landscape settings](it-ops-settings.md#vulnerabilities) (**High** by default), or known to be exploited at any severity:

- **What is announced**: a vulnerability published within the last 30 days on a product the technology was already compared on, even the first one found for that product, when it reaches that severity or is listed as exploited, or a known vulnerability that has just risen to that severity. The same applies to a vulnerability that starts to match one of your versions because a source corrected its data or Kadratis compares it better. For a row that only the fixes announced by vendors bring, the 30 days run from the day the fix entered the file, and the vulnerability must have been published within the last 180 days. One known to be exploited is announced at any age. A **Handled** vulnerability that goes back to review follows the same severity rule, at any age, for the new version only. A vulnerability to confirm that was left out of the emails is announced when a source confirms it.
- **What is not**: what you have just added is silent: a technology, a CPE identifier, a CVE.org name, or a server or an application linked to a technology. The exception is a **Handled** vulnerability that goes back to review, as above. A retired technology put back in service, the first comparison of a technology with the CVE.org list and the first reading of the fixes announced by vendors are silent too. Their results wait on this page. Your workspace can also leave out the vulnerabilities to confirm, except those known to be exploited.
- **How much**: 25 lines at most, one per technology and vulnerability. Each CVE named opens its detail. **Open the vulnerabilities** opens this page on all the vulnerabilities of the email, in every state, including those beyond the 25 lines. **Announced by one email · remove** then shows above the list: **remove** clears this filter.
- **How often**: each person hears about a vulnerability on a technology once for each version. A server that moves to another version that is still concerned sends nothing, nor does an exact version you enter for a server already announced. A version that becomes concerned at a check, for example because a first fix was incomplete, is announced. A vulnerability left out at its check is announced later only if its severity rises to the one chosen, a source confirms it or it becomes known to be exploited. A ruled-out row that matches again is announced a second time only when an email had told you it was ruled out. If the vulnerability became known to be exploited in the meantime, one email says so. When a vulnerability you were told about is ruled out, the next email says so in one line.
- **When an email could not be sent**: Kadratis sends it again at the next checks, for 7 days. It first checks again the person's rights and notification settings, and the state of the vulnerabilities: those reviewed since, or taken out of the alerts, are left out. [External feeds](external-feeds.md#state-of-the-readings) shows the emails waiting and the cause of the last failure.

The recipients are the IT owners of the technology whose account is enabled and who can read the infrastructure. For the tracked software of an application, they are the IT owners of the applications in service that track it. When a technology or an application has no IT owner with an enabled account, the email goes to the people chosen under **Notify when nobody is responsible** in the [IT landscape settings](it-ops-settings.md#vulnerabilities), if they can read the infrastructure. The line then says "No IT owner". Nobody is chosen at first, so nobody is told. No email goes out for the utilities and the Linux packages. Each person receives them once **Email notifications** is on in their notification settings (it is off at first), and can turn off these ones alone under **Technology notifications**. See [My account](my-account.md#notifications). No email goes out while email is not configured on your installation.

## Where vulnerabilities also appear

- **Technologies list**: the **Vulnerabilities to review** column, in orange when some are critical or high. See [Technologies](technologies.md#working-with-the-list).
- **Technology workspace**: the **Vulnerabilities** tab. See [Technologies](technologies.md#vulnerabilities).
- **Utility record**: the **Vulnerabilities** section. See [Utilities](utilities.md#record).
- **Assets and applications lists**: the **Vulnerabilities to review** column. See [Assets](assets.md#working-with-the-list) and [Applications](applications.md#working-with-the-list).
- **Asset and application records**: the **Vulnerabilities** tab and the badge of severe vulnerabilities in the header. See [Assets](assets.md#asset-vulnerabilities) and [Applications](applications.md#application-vulnerabilities).
- **Dashboard**: the **Vulnerabilities in your estate** tile. See [My dashboard](my-dashboard.md#vulnerabilities).
- **Kad**: the assistant answers questions about vulnerabilities and changes their state. See [Ask the assistant](#ask-the-assistant).

## Ask the assistant

[Kad](ai-assistant.md) reads the vulnerabilities with the same rights as this page. It counts rows and distinct CVE, as the page does, keeps the technologies in use in the estate when you ask, and says when Kadratis last read each source and which ones are out of date. For a technology, it says that there is no known vulnerability only after a search that succeeded, and otherwise gives the reason. It also says where an exact number is missing and which vulnerabilities it may settle, and compares two records of the same version CVE by CVE. Ask, for example: "How many critical vulnerabilities are to review on PostgreSQL, by version?" or "Which exploited CVE reach APP-4?"

Kad also answers from the **To update** tab, with the same lines in the same order. Ask, for example: "What should we update first?" or "Which updates does AST-12 need?" It gives the version to move to, what it closes, what stays to confirm or open, and the servers and applications concerned.

With `infrastructure:member`, Kad also changes the state of rows, and every change comes as a preview that you approve:

- Name a CVE to change all its rows, or add a technology, or a technology and a version.
- Or describe the rows with the filters of the page, for example the critical rows of one technology.
- Give a note to write it on every row. Without a note, each row keeps its own.

One change covers 5,000 rows at most, as **Change state**. The preview says how many rows and CVE change, and how many are out of the alerts. When rows that no longer match go back to **To review**, it counts them: they do not come back to the list. When you name no version, Kad leaves the rows still **To review** that no longer match as they are. **Accepted** is not a state: Kad offers **Handled** with a note such as "risk accepted", or **Not affected**, and waits for your choice. Ask Kad to undo a change it made in the conversation. It refuses when a row changed since.

Ask, for example: "Mark CVE-2024-3094 as not affected on TEC-3 version 5.6, the package is not installed" or "Set the critical rows of PostgreSQL 14 to handled with the note 'patched in March'".

Running the matching again (**Refresh**) stays in the **Vulnerabilities** section of the technology. See [Technologies](technologies.md#vulnerabilities).

## Tips

- **Fill in the CPE identifiers**: most catalog technologies come with them, operating systems included. For the others, search the product in the NIST CPE dictionary.
- **Add the CVE.org names**: they bring in vulnerabilities the NVD has not analysed. Many catalog technologies come with them.
- **Record versions**: a server or application without a version is potentially concerned by far more vulnerabilities, which hides the real exposure.
- **Write the note**: the next person to read the vulnerability sees what was done.
