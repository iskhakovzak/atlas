#!/bin/sh
set -eu
iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT
for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/4; do iptables -A OUTPUT -d "$net" -j REJECT; done
iptables -A OUTPUT -p tcp --dport 443 -j ACCEPT
iptables -P OUTPUT DROP
export HOME=/tmp/home
mkdir -p "$HOME"
chown node:node "$HOME"
exec setpriv --reuid=node --regid=node --clear-groups --bounding-set=-all --no-new-privs xvfb-run -a node server.mjs
