# Atlas browser on Contabo

The production host uses /opt/atlas/gateway-v1. The web deployment updates only the web image. Refresh the gateway separately for Chromium updates and whenever the allowlist, engine hints or gateway sources change. The files in this directory describe the running service. The first installation used two local image layers for Chromium and firewall packages. The Dockerfile combines these into one build.

## Rebuild

Use a clean source export of the same revision as the web app. Do not build from the live directory containing keys. Keep shell scripts LF. Export the two generated files into the root of that clean build context only.

```sh
node --experimental-strip-types scripts/export-importer-hosts.mjs supported-store-hosts.json importer-engine-hints.json
docker build -f deploy/vps/browser/Dockerfile -t atlas-gateway:base .
```

Use a private IPv4 Docker bridge called atlas-browser-net with outbound access, no exposed ports. Keep Chromium sandboxing on. The local profile.json uses the [Playwright Chromium profile](https://github.com/microsoft/playwright/blob/main/utils/docker/seccomp_profile.json) (original SHA256 cc3e61cabda6bbc1e53e54d27ba4d55a9d3be829b6dd1a596f4a7b31b1cc7849) with chroot added to the namespace rule. The entrypoint applies IPv4 egress rules before dropping all capabilities. Do not use a host network or enable IPv6 without corresponding firewall rules.

Install server.mjs and init.sh here alongside profile.json. Use a dedicated random signing key in keys/sign and a TLS pair in keys/tls.crt and keys/tls.key with DNS SAN atlas-browser. Allow only the container service UID and root to read the keys. Export the public certificate to trust.crt. The service uses an ephemeral browser profile. To start a new instance from this directory when no instance is already running use

```sh
docker run -d --restart unless-stopped --name atlas-browser --network atlas-browser-net --read-only --tmpfs /tmp:rw,nosuid,nodev,size=512m --shm-size 256m --cpus=1.5 -m 1800m --pids-limit 300 --init --cap-drop ALL --cap-add NET_ADMIN --cap-add SETUID --cap-add SETGID --cap-add SETPCAP --cap-add CHOWN --security-opt no-new-privileges --security-opt seccomp="$PWD/profile.json" --log-opt max-size=5m --log-opt max-file=2 --mount type=bind,src="$PWD/keys",dst=/keys,readonly --mount type=bind,src="$PWD/server.mjs",dst=/gateway/server.mjs,readonly --mount type=bind,src="$PWD/init.sh",dst=/gateway/init.sh,readonly atlas-gateway:base sh init.sh
```

The web service keeps its original edge network, also joins the external atlas-browser-net network, mounts trust.crt at /run/atlas/gateway.crt read-only and uses an additional root-only gateway.env with NODE_EXTRA_CA_CERTS pointing to this path, ATLAS_TASHKENT_PROXY_URL=https://atlas-browser/v1/fetch and matching ATLAS_TASHKENT_PROXY_SECRET. Never commit this file or the live compose backups. The legacy PC settings remain overridden. Check the certificate expiry and replace the pair and client trust together before expiry.

## Verification and rollback

An empty POST without Content-Type returns HTTP 415. Verify a signed request via the public import form with a fresh product and correlate the merchant and response code in the browser log. For bulk checks mount check.mjs at /srv/atlas/test-gw.mjs in a disposable web image with tests, a JSON array of public product URLs at /cases.json, the public certificate via NODE_EXTRA_CA_CERTS and the dedicated signing key at /sign, all read-only. Run node --experimental-strip-types test-gw.mjs on the private network without production storage. Never mount the customer database. Review results per product, including price ranges.

Three consecutive failed local browser checks exit the process so Docker restarts the container. On rollback restore only the prior network, environment and trust settings in web compose under the normal deployment lock, keeping the current application image. Recheck web health and the import monitor. Reverting to the earlier PC route reintroduces its availability dependency.
