#!/bin/sh
# Builds the online preview into the folder given as $1.
set -e
cd "$(dirname "$0")/.."
mkdir -p "$1"
cp -r public/. "$1"/
cp demo/demo-api.js "$1"/api.js
cat >> "$1"/style.css <<'CSS'
#demo{background:#fbfcfb;color:#17171a;font-size:14px;order:-1;direction:ltr}#demo .in{display:flex;flex-wrap:wrap;gap:0 18px;align-items:center;padding-block:4px}#demo span{flex:1 1 220px}#demo a{padding:10px 0;font-weight:700}
CSS
sed -i 's|<meta name="description"[^>]*>|<meta name="claude:search" content="Clickable preview of a shop portal called Numra, for special Palestinian number plates, in Arabic and English. A buyer types a number to see it on a sports car in a red-lit garage, browses plates and chats; an admin lists plates, sets pictures and prices, hides or shows them, replies to chats, marks plates as sold and sees a sales dashboard. About us tells the story of founder Noor Majdalawi with photos. Dark, cinematic car-photo look with white and green plates.">|' "$1"/index.html
