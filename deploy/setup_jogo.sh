#!/usr/bin/env bash
# Instala/atualiza o Desafio Invertido na VM Oracle (Ubuntu 22.04), ao lado do AgroClima e do PetMed.
#
# Uso (dentro da VM):
#   bash ~/desafio-invertido/deploy/setup_jogo.sh jogo.rumo.tec.br seu-email@exemplo.com
#
# Idempotente: rode de novo sempre que atualizar o código (git pull).
set -euo pipefail

DOMAIN="${1:?Informe o domínio. Ex.: bash setup_jogo.sh jogo.rumo.tec.br email@exemplo.com}"
EMAIL="${2:?Informe um e-mail (usado no certificado HTTPS)}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP=/opt/desafio-invertido
PORT=3100
export DEBIAN_FRONTEND=noninteractive

echo "== 1/6 Node.js 20"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
sudo apt-get install -y rsync nginx certbot python3-certbot-nginx >/dev/null
node -v

echo "== 2/6 Usuário do serviço e código em $APP"
id desafio >/dev/null 2>&1 || sudo useradd --system --home "$APP" --shell /usr/sbin/nologin desafio
sudo mkdir -p "$APP"
sudo rsync -a --delete --exclude 'node_modules/' --exclude '.git/' "$SRC/" "$APP/"

echo "== 3/6 Dependências"
sudo npm ci --omit=dev --prefix "$APP" --no-audit --no-fund 2>/dev/null || sudo npm install --omit=dev --prefix "$APP" --no-audit --no-fund
sudo chown -R root:desafio "$APP"
sudo chmod -R o-w "$APP"

echo "== 4/6 Serviço (reinicia sozinho se cair e ao ligar a VM)"
sed "s|__APP__|$APP|g; s|__PORT__|$PORT|g" "$SRC/deploy/desafio.service" | sudo tee /etc/systemd/system/desafio.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable desafio >/dev/null
sudo systemctl restart desafio
sleep 2
curl -fsS "http://127.0.0.1:$PORT/health" && echo " <- servidor do jogo respondendo"

echo "== 5/6 nginx (só o domínio $DOMAIN; os outros sites não são tocados)"
if [ ! -f /etc/nginx/sites-available/desafio ] || ! sudo grep -q "listen 443" /etc/nginx/sites-available/desafio; then
  sed "s|__DOMAIN__|$DOMAIN|g; s|__PORT__|$PORT|g" "$SRC/deploy/nginx-jogo.conf" | sudo tee /etc/nginx/sites-available/desafio >/dev/null
fi
sudo ln -sf /etc/nginx/sites-available/desafio /etc/nginx/sites-enabled/desafio
if ! sudo nginx -t; then
  sudo rm -f /etc/nginx/sites-enabled/desafio
  echo "!! Configuração do nginx do jogo inválida. Site desativado; AgroClima e PetMed não foram afetados."
  exit 1
fi
sudo systemctl reload nginx

echo "== 6/6 HTTPS"
if ! sudo grep -q "listen 443" /etc/nginx/sites-available/desafio; then
  if sudo certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos -n --redirect; then
    echo "HTTPS ativado."
  else
    echo "!! O certificado falhou. Confira se o DNS de $DOMAIN aponta para $(curl -s ifconfig.me) e rode:"
    echo "   sudo certbot --nginx -d $DOMAIN -m $EMAIL --agree-tos -n --redirect"
  fi
fi

echo
echo "Pronto! Abra https://$DOMAIN"
echo "Logs: sudo journalctl -u desafio -f"
