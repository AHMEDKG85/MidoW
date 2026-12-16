# Mido Optics – QR label update

- Printed labels now contain a real QR code whose payload is the product's existing `barcode` value (for example `MO00000001`).
- No inventory IDs, barcode values, Firestore documents, sales, movements, purchases, or backup formats are migrated or rewritten.
- Label layout places a large high-contrast QR code on the left side (with full 4-module quiet zone) and displays the brand, color, selling price, and fallback product code on the right.
- The camera scanner supports QR plus common 1D formats including Code 128. Existing USB 1D readers can still enter/scan legacy Code 128 labels. New QR labels require the app camera or a 2D QR-capable reader.
- A4 placement remains automatic from the selected label dimensions. Thermal presets remain 50×30 mm and 40×20 mm, with custom dimensions supported.

Recommended first print: use 50×30 mm and test one label with the phone camera before printing a full batch.
