/**
 * The Ed25519 public keys (PEM, SPKI) that sign the Kadratis advisories feed: the current one and
 * the backup one. One valid signature is enough, so a lost key does not force every installation to
 * update. With an empty list, the feed would be neither read nor shown.
 *
 * Only the keys of `keys/` in the public repository `kanap-hq/kadratis-advisories` belong here,
 * never the test key of its `example/` folder.
 */
export const KADRATIS_FEED_KEYS: readonly string[] = [
  // keys/current.pub.pem
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA+rTXbm5iHOYynSyyDKYgUcN6Ei0hSX6wRbCR4ZgtJg4=
-----END PUBLIC KEY-----`,
  // keys/backup.pub.pem
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAG+z4ExMI4VJgFyU3bKps1jbS4tSLLDPeS2Rt7D+z44o=
-----END PUBLIC KEY-----`,
];
