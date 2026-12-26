/**
 * The Ed25519 public keys (PEM, SPKI) that sign the Kadratis advisories feed: the current one and
 * the backup one. One valid signature is enough, so a lost key does not force every installation to
 * update. While the list is empty, the feed is neither read nor shown.
 *
 * Only the keys of `keys/` in the public repository `kanap-hq/kadratis-advisories` belong here,
 * never the test key of its `example/` folder.
 */
export const KADRATIS_FEED_KEYS: readonly string[] = [];
