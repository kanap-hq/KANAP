# External feeds

The External feeds page turns on or off the public sources Kadratis reads: the published vulnerabilities, the CVE.org list, the fixes announced by vendors, the packages of the Linux distributions and the technology catalog. It shows when each one was last read, and holds the NVD key.

## Where to find it

- Module: **Administration**
- Path: **Administration → Installation → External feeds**
- Route: `/admin/installation/feeds`
- Access: on an on-premise installation, the **Administrator** role with access to all data; on the hosted service, the platform administrator, on the platform host. Anyone else sees the access denied page.

On the hosted service, the feeds serve every workspace of the platform.

## Sources

Each source has a switch. A switch is saved as soon as you flip it and applies at once, with no restart: the pages, columns, dashboard tile, notifications and Kad's answers that depend on it appear or disappear. Your own menus follow immediately; other people's menus follow when they next open Kadratis or reload the page.

| Switch | What it reads | Default |
|--------|---------------|---------|
| **Vulnerabilities (NVD, CISA, EPSS, ENISA)** | The vulnerabilities published by the NVD, every 6 hours, for the CPE products your technologies name, and for the Linux kernel when a server has one that is examined. Also the exploitation signals: the CISA catalog of known exploited vulnerabilities, ENISA's European vulnerability database and the daily EPSS scores. See [Vulnerabilities](vulnerabilities.md). | On in the cloud, off on-premise |
| **Published CVE list (CVE.org)** | The records publishers write about their own products, read with the vulnerabilities. Available only while the vulnerabilities are on. | Follows the vulnerabilities |
| **Fixes announced by vendors, by Kadratis (CC BY-SA 4.0)** | The fixes vendors announce and the public databases do not always give, for products such as Grafana, NGINX or Keycloak. Available only while the vulnerabilities are on. See [Fixes announced by vendors](#vendor-fixes). | Follows the vulnerabilities |
| **Linux packages** | The fixes of the Linux distributions your servers and containers run, compared with their packages. Available only while the vulnerabilities are on. See [Linux packages](#linux-packages). | Follows the vulnerabilities |
| **Technology catalog (endoflife.date)** | The new versions and end of support dates of the catalog products your technologies come from, every day. Off, each Kadratis version brings its own catalog at start. See [Versions from the catalog](technologies.md#versions-from-the-catalog). | On in the cloud, off on-premise |

Turning on the vulnerabilities or the technology catalog starts the first reading at once. The page says so: the first reading can take several minutes, longer for the vulnerabilities with the CVE.org list. The fixes announced by vendors are read within seconds.

On the hosted service, turning the vulnerabilities off asks for a confirmation first, because their pages, columns and alerts disappear from every workspace. **Cancel** or **Escape** keeps them on. The data already read is kept.

### Linux packages { #linux-packages }

**Linux packages** is read with the vulnerabilities, in the cloud and on-premise. It has its own switch, on by default with the vulnerabilities. Under the switch, one line per distribution shows once a server whose inventory lists its packages, or a [container](vulnerabilities.md#containers) of an application, runs a distribution Kadratis reads.

- **What it reads**: the security advisories of Ubuntu, Debian, Red Hat, AlmaLinux, SUSE and Alpine and, for Ubuntu, Debian and Alpine, the lists of their packages. Only the distributions your servers and containers run are read, once a day at most, and only when the file changed. Ubuntu's file is read again at once when a server runs a kind of kernel no other server had.
- **When a file is wrong**: a file that is cut, or that no longer names a version of a distribution your servers run, never replaces the last reading. The line of the distribution says so on this page. A failure on one version leaves the others up to date.
- **What is sent**: nothing about your servers or containers. Kadratis downloads the public files whole, and compares them with your packages on its own server.
- **Without internet access**: on-premise, `LINUX_PACKAGES_FEED_URL` names a mirror or a folder where you copy the files (see [Linux packages from a mirror](on-premise/configuration.md#linux-packages-mirror)). Without it nothing is read, and the record of each server or application says that the packages are not examined. With a mirror or a folder, the date of the reading is the date of the copied files. When a web mirror does not give that date, the line says **Date of the files unknown**: check on the mirror that the copy is recent.
- **When you turn it off**: Kadratis downloads nothing more from the distributions and examines no package. Within moments, the package updates leave the lists, and the servers and containers concerned join **Not verified**, with the reason on their record. The other sources still compare the version of their system, which shows few of its vulnerabilities. When you turn it on again, the updates come back at once from the files already read, then the files are read again. Your states and notes are kept. No email goes out either way. A change in the configuration file applies at the next reading.
- **Licenses**: each line names the publisher of the data and its license.

See [Linux packages](vulnerabilities.md#linux-packages) for the effect on your vulnerabilities.

### Fixes announced by vendors { #vendor-fixes }

**Fixes announced by vendors, by Kadratis (CC BY-SA 4.0)** is read every 6 hours with the vulnerabilities, in the cloud and on-premise. It has its own switch, on by default with the vulnerabilities.

- **What it reads**: one public file, published and signed by Kadratis. For a product and a vulnerability, the file says in which versions the vendor fixed it, with the page and the passage of the release notes that announce it.
- **What it covers**: some products only, whose vendors announce their fixes in public release notes or security advisories, Cisco's included. A missing product or vulnerability says nothing: your version may be concerned or not.
- **What is sent**: nothing about your technologies. Kadratis downloads the whole file, then compares it with your versions on its own server.
- **Where it comes from**: `raw.githubusercontent.com`. On-premise, `KADRATIS_FEED_URL` names a mirror (see [On-premise configuration](on-premise/configuration.md#optional-vulnerabilities)).
- **What is refused**: a file that is damaged, wrongly signed, older than the last one read, or dated more than a day ahead. The fixes already read are kept, and a line gives the reason.
- **When you turn it off**: Kadratis stops downloading the file and removes the fixes it had read. Within moments, the vulnerabilities that only this source finds leave the lists, and the others follow the NVD and CVE.org. When you turn it on again, they come back with the states and notes you had set. No email goes out either way, nor for what the vendors announced in between. A change in the configuration file applies at the next reading.
- **License**: anyone may reuse the file under CC BY-SA 4.0, by crediting Kadratis. It is public, in the [kadratis-advisories](https://github.com/kanap-hq/kadratis-advisories) repository on GitHub.

See [How Kadratis finds them](vulnerabilities.md#how-kanap-finds-them) for the effect on your vulnerabilities.

### State of the readings

Under each switch, a line gives the date and time of the last successful reading, or **Not read yet**. When a vulnerability source has not been read for more than 3 days (14 days for a Linux distribution), the line turns orange and says that this data is too old. When a later reading failed, a second line gives its date and its cause. While a reading runs, the line says **Reading…**. The lines refresh every 30 seconds.

The fixes announced by vendors have one more line: the date and time their file was written. Past 24 hours, the line turns orange and says that new fixes no longer arrive: the publication of the file, or your mirror, has stopped. The fixes already read still count.

When vulnerability emails could not be sent, a line under the switch of the vulnerabilities gives their number, for example "2 emails waiting to be sent". The next line gives the date and the cause of the last failure, such as a mail server that refuses the connection. On the hosted service, the number covers every active workspace. Kadratis tries again at the next readings, for 7 days. After that, the emails are given up: the line says "Some vulnerability emails were not sent", and the cause stays until an email is sent. See [Email notifications](vulnerabilities.md#email-notifications).

When the scheduled task of a source is turned off in [Scheduled tasks](scheduled-tasks.md), a line says so: only the readings started on demand run. The CVE.org list, the Linux packages and the fixes announced by vendors have no task of their own; they are read by the `vulnerability-feed` task.

## NVD key

The NVD key is optional. With it, the NVD allows 50 requests per 30 seconds instead of 5, so the first reading finishes sooner. Request it free of charge on the [NVD website](https://nvd.nist.gov/developers/request-an-api-key); it arrives by email.

- **Test** sends one request to the NVD with the key typed, or with the saved key when the field is empty, and says in one sentence whether the NVD accepts the key, refuses it, or does not answer.
- **Save** stores the key, encrypted. The page never shows it again: it shows only that a key is set. **Replace** then **Save** with an empty field removes it.

Storing a key needs the encryption secret of the installation (`SETTINGS_ENCRYPTION_SECRET`). Without it, the card says the key cannot be stored.

## Settings from the configuration file

The configuration file wins. When it sets `VULNERABILITY_FEED_ENABLED`, `CVE_LIST_FEED_ENABLED`, `KADRATIS_FEED_ENABLED`, `LINUX_PACKAGES_FEED_ENABLED`, `TECHNOLOGY_CATALOG_SYNC_ENABLED` or `NVD_API_KEY`, the matching switch or card shows the file's value, locked, with **Set in the configuration file**. **Test** stays available for a key from the file. To set the value on this page, remove the line from the file and restart Kadratis. The variables are described in [On-premise configuration](on-premise/configuration.md#optional-vulnerabilities).

The mirror addresses (`NVD_API_BASE_URL`, `CVE_LIST_EXPORT_URL`, `ENDOFLIFE_API_BASE_URL` and the others) and the exchange rate key stay in the configuration file.

## Outbound addresses

A source that is on needs outbound HTTPS, port 443, from the API to these addresses, or to your mirrors:

| Source | Addresses |
|--------|-----------|
| Vulnerabilities | `services.nvd.nist.gov`, `raw.githubusercontent.com`, `epss.empiricalsecurity.com`, `euvdservices.enisa.europa.eu` |
| CVE.org list | `api.github.com`, `github.com`, `release-assets.githubusercontent.com` |
| Linux packages | `security-metadata.canonical.com`, `archive.ubuntu.com`, `osv-vulnerabilities.storage.googleapis.com`, `deb.debian.org`, `dl-cdn.alpinelinux.org` |
| Fixes announced by vendors | `raw.githubusercontent.com` |
| Technology catalog | `endoflife.date` |

See [Firewall rules](on-premise/configuration.md#firewall-rules) for the full list.

## Audit

Every change is recorded in the audit log, with the switches changed. For the NVD key, the entry says only that a key is set or replaced, never its value.
