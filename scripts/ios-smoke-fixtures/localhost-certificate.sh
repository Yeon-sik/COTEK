#!/usr/bin/env bash
set -euo pipefail
scratch=${1:?isolated simulator fixture directory required}
[[ -d "$scratch" && ! -e "$scratch/ca.key" && ! -e "$scratch/leaf.key" ]]
umask 077
cat > "$scratch/ca.cnf" <<'EOF'
[req]
distinguished_name = dn
prompt = no
x509_extensions = ca
[dn]
CN = Personal OS ephemeral simulator CA
[ca]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
EOF
cat > "$scratch/leaf.cnf" <<'EOF'
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:localhost,IP:127.0.0.1
EOF
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -sha256 -keyout "$scratch/ca.key" -out "$scratch/ca.pem" -config "$scratch/ca.cnf" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout "$scratch/leaf.key" -subj /CN=localhost -out "$scratch/leaf.csr" 2>/dev/null
openssl x509 -req -in "$scratch/leaf.csr" -CA "$scratch/ca.pem" -CAkey "$scratch/ca.key" -CAcreateserial -days 2 -sha256 -extfile "$scratch/leaf.cnf" -out "$scratch/leaf.pem" 2>/dev/null
