const accessForm = document.querySelector("#accessForm");
const emailInput = document.querySelector("#emailInput");
const messageText = document.querySelector("#messageText");
const downloadActions = document.querySelector("#downloadActions");
const downloadLink = document.querySelector("#downloadLink");
const storeLink = document.querySelector("#storeLink");

function setMessage(text = "") {
  messageText.textContent = text;
}

async function lookupAccess(event) {
  event.preventDefault();

  try {
    setMessage("");
    downloadActions.hidden = true;

    const response = await fetch("/api/lookup-access", {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ email: emailInput.value })
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not look up access.");
    }

    downloadLink.href = result.downloadUrl;
    downloadActions.hidden = false;
    setMessage(`Found paid access for ${result.email}.`);

    if (result.chromeWebStoreUrl) {
      storeLink.href = result.chromeWebStoreUrl;
      storeLink.hidden = false;
    } else {
      storeLink.hidden = true;
    }
  } catch (error) {
    setMessage(error.message);
  }
}

accessForm.addEventListener("submit", lookupAccess);
