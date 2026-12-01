#!/usr/bin/env bash
set -euo pipefail

# Conserver les sources et la liste de miroirs du runner : remplacer Azure/EC2 par
# archive.ubuntu.com supprime le repli quand ce dernier est justement indisponible.
# Borner les tentatives APT et refuser des index incomplets avant l'installation,
# plutôt que d'attendre le timeout du job en téléchargeant depuis un miroir en panne.
if [[ "${RUNNER_OS:-}" == "Linux" ]]; then
  # APT lit les fragments par ordre lexical ; passer après le zz-retries du runner.
  sudo tee /etc/apt/apt.conf.d/zzzz-refapp-playwright >/dev/null <<'EOF'
Acquire::Retries "1";
Acquire::http::Timeout "15";
Acquire::https::Timeout "15";
APT::Update::Error-Mode "any";
EOF
  apt-config dump Acquire::Retries Acquire::http::Timeout Acquire::https::Timeout APT::Update::Error-Mode
fi

# Exécuter le Playwright du package appelant, tel que verrouillé par son lockfile.
pnpm exec playwright install --with-deps "$@"
