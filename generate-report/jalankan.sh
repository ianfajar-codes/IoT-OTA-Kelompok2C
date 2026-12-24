#!/usr/bin/env bash
# Pemakaian: ./jalankan.sh 2026-12-01 2026-12-17
set -euo pipefail

AWAL="${1:?periode awal wajib diisi (YYYY-MM-DD)}"
AKHIR="${2:?periode akhir wajib diisi (YYYY-MM-DD)}"
KERJA="$(mktemp -d)"
trap 'rm -rf "$KERJA"' EXIT

# Deteksi perintah Python (python3 di Linux/WSL, python di Windows)
if command -v python3 >/dev/null 2>&1; then
  PY="python3"
elif command -v python >/dev/null 2>&1; then
  PY="python"
else
  echo "Error: python3 maupun python tidak ditemukan di PATH." >&2
  exit 1
fi

# Pastikan gnuplot dan pdflatex tersedia
for tool in gnuplot pdflatex; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Error: '$tool' tidak ditemukan di PATH." >&2
    exit 1
  fi
done

# Konversi path folder temp agar aman dibaca MiKTeX (pdflatex Windows)
if command -v cygpath >/dev/null 2>&1; then
  KERJA_TEX="$(cygpath -m "$KERJA")"
else
  KERJA_TEX="$KERJA"
fi

mkdir -p dat gbr hasil

echo "[1/5] Menarik data dari Azure Cosmos DB ($AWAL s/d $AKHIR)..."
"$PY" tools/tarik_data.py --awal "$AWAL" --akhir "$AKHIR" --stat hasil/stat.json --dat-dir dat

echo "[2/5] Menghitung SHA-256 stat.json..."
sha256sum hasil/stat.json > hasil/stat.json.sha256

echo "[3/5] Merender grafik gnuplot..."
for gp in gnuplot/*.gp; do
  [ "$gp" = "gnuplot/umum.gp" ] && continue
  [ -e "$gp" ] || continue
  gnuplot "$gp"
done

echo "[4/5] Membangkitkan makro nilai.tex..."
"$PY" tools/bangkit_nilai.py --stat hasil/stat.json --keluar nilai.tex

echo "[5/5] Mengompilasi PDF (pdflatex tanpa shell-escape)..."
for _ in 1 2; do
  timeout 120 pdflatex -interaction=nonstopmode -no-shell-escape \
    -output-directory "$KERJA_TEX" template/laporan.tex
done

OUT_PDF="hasil/laporan_$(date -u +%Y%m%d).pdf"
cp "$KERJA/laporan.pdf" "$OUT_PDF"
sha256sum "$OUT_PDF" > hasil/laporan.sha256
echo "Selesai: $OUT_PDF"