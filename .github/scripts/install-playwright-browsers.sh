#!/usr/bin/env bash
set -euo pipefail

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

  mirror_lists=()
  while IFS= read -r -d '' mirror_list; do
    mirror_lists+=("$mirror_list")
  done < <(find /etc/apt -maxdepth 1 -type f -name 'apt-mirrors*.txt' -print0)

  if [[ ${#mirror_lists[@]} -gt 0 ]]; then
    preferred_mirror='http://azure.archive.ubuntu.com/ubuntu/'
    prefer_azure=true
    # Un index rapide ne prouve pas le débit des paquets : essayer un vrai .deb,
    # sans l'installer, avec une borne totale de 10 s et de 5 s sous 256 Kio/s.
    probe_path=$(apt-cache --no-all-versions show fonts-liberation 2>/dev/null | awk '$1 == "Filename:" && !filename { filename = $2 } END { print filename }') || probe_path=''
    if [[ "$probe_path" == pool/*.deb ]]; then
      if ! curl --fail --silent --show-error --location \
        --connect-timeout 5 --max-time 10 --speed-limit 262144 --speed-time 5 \
        --output /dev/null "${preferred_mirror}${probe_path}"; then
        echo 'Azure package probe failed or was too slow; keeping the native APT mirror order.'
        prefer_azure=false
      fi
    else
      # Certaines images n'ont plus les index en cache. Ne pas rendre le choix du
      # miroir dépendant de ce cache : APT conserve dans tous les cas son repli.
      echo 'No cached package path for the probe; trying Azure with native APT fallback.'
    fi

    if [[ "$prefer_azure" == true ]]; then
      preferred_entry="${preferred_mirror}"$'\tpriority:0'
      preferred_mirrors=$(mktemp)
      trap 'rm -f "$preferred_mirrors"' EXIT
      for mirror_list in "${mirror_lists[@]}"; do
        if ! grep -Fxq "$preferred_entry" "$mirror_list"; then
          # APT essaie la priorité la plus basse en premier. Conserver intégralement
          # les entrées natives derrière Azure, ainsi que les sources et Signed-By.
          {
            printf '%s\n' "$preferred_entry"
            cat "$mirror_list"
          } > "$preferred_mirrors"
          sudo tee "$mirror_list" < "$preferred_mirrors" >/dev/null
        fi
      done
      echo 'APT prefers Azure; all native mirrors remain available as fallback.'
    fi
  fi
fi

# Exécuter le Playwright du package appelant, tel que verrouillé par son lockfile.
pnpm exec playwright install --with-deps "$@"
