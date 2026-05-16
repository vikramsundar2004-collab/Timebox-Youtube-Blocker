# Chrome Web Store Release Notes

Chrome Web Store payments are deprecated, so this project uses Stripe on the website instead.

Recommended release setup:

1. Publish the extension package to the Chrome Web Store as a free listing.
2. Set `CHROME_WEB_STORE_URL` in `.env` to that listing URL.
3. Keep the $5 purchase on this website.
4. After payment, the success page can show both the direct download link and the free Chrome Web Store listing.
5. Existing paid users can use `/access.html` to recover a download link without paying again.

Do not make the Chrome Web Store listing a second paid product. That would charge website buyers twice.
