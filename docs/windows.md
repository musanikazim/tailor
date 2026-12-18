# Fintizan Tailor for Windows

## Set up the main PC

Use a dedicated 64-bit Windows PC with Microsoft Edge installed, an encrypted
system drive and an administrator account. Allow several GB of free space
for installation, upgrades and backups, plus room for growing shop data.
Use Windows 11 on a supported patch level. This is an unsigned evaluation
build. File properties and Installed Apps identify Fintizan. The Windows
security prompt can still display Unknown publisher. Verify its source and SHA-256 with the supplier before running it.
Follow your organization's application approval policy. Use invented orders
until your installation and recovery procedure have been checked.

1. Download `Fintizan-Tailor-Setup.exe` on the main PC. Close any active
   counter sessions. Double-click the installer and approve the Windows
   administrator dialog. Select a new folder on a fixed local drive
   with persistent Windows file permissions, such as NTFS or ReFS.
   Selecting a drive alone, for example `E:\`, uses `E:\Fintizan Tailor`.
   A nested folder such as `E:\Fintizan\Products\Tailor Shop` works.
   Use a full path up to 50 characters, including the drive letter. Keep
   the installation separate from source code and other applications.
   An installed service keeps its original location during upgrades.
   If the Visual C++ runtime is missing, setup needs internet access to
   download and verify it from Microsoft.
2. Watch the extraction and service status messages. After the checks,
   click Finish. On a new installation the service creates a unique login
   in the protected `Store\first.txt` file. Press the Windows key and search
   for **Fintizan first sign-in**. Open it and approve the administrator
   request to read the username and temporary password.
   Keep the file private. After changing the password, restart the service
   between shifts to clear the file.
3. Open the **Fintizan Tailor** desktop shortcut. The default address is
   `http://localhost:17480`. Select the platform administrator option,
   leave the shop code empty, enter `platform` and the temporary password,
   and change the password immediately.
4. Open **Shops → New shop**. Set the code and create a separate shop
   administrator. Use **Copy password** to save the one-time shop
   password privately before closing the dialog. Sign out. Sign in with
   the new shop code and account.
   Configure the branch, receipt series, staff roles and forms. See
   [the illustrated guide](guide/README.md#chapter-4) from page 4 onward
   or [the Urdu guide](Fintizan-Shop-Guide-Urdu.pdf). Skip the Docker
   commands in those guides. Use the Windows server address in this guide.
5. Create one account per person and verify branch access before sharing
   the link. Staff can close their browser without stopping the server.
   Keep the PC awake, connected to power and on the network during business
   hours. The service starts automatically after a reboot.

## Choosing another drive after uninstalling

Uninstalling leaves the shop records on their original drive. Reinstalling
in that same folder reuses the database and accounts. Choosing a new
folder initializes a separate database with a new platform password.
Setup does not migrate or erase the previous records. If you need the old
shop, select its original folder. Keep a verified backup before moving PCs
or disks.

Choose a new folder on a local volume with Windows permissions.
FAT32 and exFAT lack the permissions needed to protect these records.
For example, try `E:\Fintizan Tailor` if the folder you first selected is
shared or writable by other users. Avoid network shares,
junctions and symbolic links. Do not format a drive to resolve a setup
warning. Use the folder selection screen to choose a supported path.

## Configure a new shop

- Shop accounts open on **Dashboard**. The Owner sees business figures.
  Staff without **View dashboard** see their branch and permitted actions.
  Financial figures also require **View payments and amounts**. Give each person only
  the access needed for their work.
- Save the branch, then choose **Branches → Edit → Receipt numbers**.
  Set the prefix, separator, digits and start number. Check the preview
  and choose Save within the receipt section before submitting orders.
- **Integrations** manages access for websites and accounting systems.
  **Message settings** controls SMS, WhatsApp and email. The test provider
  records messages without delivering them. Review them in **Messages**.

## Connect other devices

Open **Start → Fintizan → Manage shop server** on the host as an administrator.
The menu displays the current address and backup time. Schedule address
changes between shifts. Each mode uses one canonical address for browser
sign-in and new receipt QR codes. Everyone, including the host operator,
should use the selected address. Reprint slips if an old link stops working.

- **4 — This PC only.** Default. Other devices cannot use a localhost link.
- **5 — Private LAN.** Ask your network administrator to configure a stable
  DNS name resolving to the host and install a trusted HTTPS certificate
  for that exact name in Local Computer → Personal with an exportable
  private key. Use a certificate dedicated to this service. Make sure
  clients trust the issuer. Enter the DNS name. The service uses HTTPS on
  port 17443. The firewall rule is limited to the local subnet on Private
  networks. Share the displayed address. Repeat after certificate renewal.
- **6 — Tailscale.** Install and authorize Tailscale on the host and each
  remote device. Enable MagicDNS and HTTPS, restrict access to approved
  users and reserve the host's HTTPS root for this shop. Choose 6 and
  confirm SHARE. Use the displayed private HTTPS address. Internet access
  is needed for remote connections. Do not enable public Funnel access.
  When retiring the address also turn off its Serve mapping using
  Tailscale's administration tools.

Never forward the internal database, queue, API or worker ports. The shop's
own account permissions still apply to users on either network. The host
needs no Docker or manual database installation. This version does not
synchronize independent installations or provide automatic cloud failover.

## Back up, restore and update

The default application location is `C:\Program Files\Fintizan Tailor\current`.
For a custom location, substitute your chosen folder. The protected sibling
folder `Store` contains PostgreSQL data, file objects,
the job queue, encryption keys, service logs and backups. Do not share that
folder over the network, move the installation or delete keys. The backup
folder includes sensitive records and keys. Restrict access accordingly.

- Choose **2** to request a backup. Verify a completed dump and the
  last-success time. The service also schedules snapshots every five
  minutes. It retains recent database dumps for about 90 minutes and one
  per day for about 30 days. The object copy is cumulative. Monitor disk
  usage and maintain an encrypted, versioned copy on another device.
  Losing the drive can destroy both live records and local backups.
- To restore on the same host, stop taking orders, capture the current
  state with **2**, and use **3**. Choose a UTC timestamp carefully.
  Type RESTORE only after confirming that later changes should be set
  aside. The service loads the selected dump into a separate database
  and retains the old database under a timestamped name. Sign in again,
  reconcile activity since the snapshot, and check the last receipt,
  balances, photos and outstanding jobs. A database restore cannot undo
  notifications already sent. This is a local restore procedure. For a
  lost host, retain a complete cold copy of Store and the matching
  installer under your administrator's recovery plan.
- To upgrade, use **2**, verify the backup, close all sessions and run
  the new approved installer over the existing copy. The service keeps
  its data and keys. Verify the last order before reopening the counter.
  Do not install a previous version over a migrated database.
- Uninstall from Windows Installed apps. The service and binaries are
  removed. Store is deliberately retained. Arrange secure disposal with
  the shop owner before transferring or retiring a PC.

## Troubleshooting

Choose **1** to restart or **8** to stop. Option **7** shows the initial
temporary password if still available. After changing it, restart to
clear the temporary file. For a failed installation inspect `install.log`
and the service logs under Store locally. Check the disk, Microsoft Edge,
Windows runtime and reserved ports 17432, 17479, 17480, 17481 and 17482.
Keep staff passwords, keys, backups and customer details out of support tickets.
