const statusText = document.querySelector("#statusText");
const downloadActions = document.querySelector("#downloadActions");
const downloadLink = document.querySelector("#downloadLink");
const storeLink = document.querySelector("#storeLink");

async function verifyCheckout() {
  const sessionId = new URLSearchParams(window.location.search).get("session_id");

  if (!sessionId) {
    statusText.textContent = "Missing Stripe Checkout Session ID.";
    return;
  }

  try {
    const response = await fetch(`/api/session/${encodeURIComponent(sessionId)}`);
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not verify payment.");
    }

    statusText.textContent = `Ready for ${result.email}. This download link expires in 24 hours.`;
    downloadLink.href = result.downloadUrl;
    downloadActions.hidden = false;

    if (result.chromeWebStoreUrl) {
      storeLink.href = result.chromeWebStoreUrl;
      storeLink.hidden = false;
    }
  } catch (error) {
    statusText.textContent = error.message;
  }
}

void verifyCheckout();
