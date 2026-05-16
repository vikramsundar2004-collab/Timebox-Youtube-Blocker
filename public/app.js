const checkoutButton = document.querySelector("#checkoutButton");
const checkoutMessage = document.querySelector("#checkoutMessage");

function setMessage(text = "") {
  checkoutMessage.textContent = text;
}

async function startCheckout() {
  try {
    setMessage("");
    checkoutButton.disabled = true;
    checkoutButton.textContent = "Opening Stripe...";

    const response = await fetch("/api/create-checkout-session", {
      method: "POST",
      headers: {
        "content-type": "application/json"
      }
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not start checkout.");
    }

    window.location.href = result.url;
  } catch (error) {
    setMessage(error.message);
    checkoutButton.disabled = false;
    checkoutButton.textContent = "Get the extension for $5";
  }
}

checkoutButton.addEventListener("click", startCheckout);

const searchParams = new URLSearchParams(window.location.search);

if (searchParams.get("checkout") === "cancelled") {
  setMessage("Checkout was cancelled. No charge was made.");
}
