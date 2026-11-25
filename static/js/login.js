// Login Page Interactions

document.addEventListener("DOMContentLoaded", () => {
    const loginForm = document.getElementById("loginForm");
    const userIdInput = document.getElementById("user_id");
    const passwordInput = document.getElementById("password");
    const togglePasswordBtn = document.getElementById("togglePassword");
    const loginButton = document.getElementById("loginButton");
    const messageEl = document.getElementById("message");

    // Toggle password visibility
    if (togglePasswordBtn && passwordInput) {
        togglePasswordBtn.addEventListener("click", () => {
            const isHidden = passwordInput.type === "password";
            passwordInput.type = isHidden ? "text" : "password";
            togglePasswordBtn.textContent = isHidden ? "Hide" : "Show";
            togglePasswordBtn.setAttribute(
                "aria-label",
                isHidden ? "Hide password" : "Show password"
            );
        });
    }

    // Basic client-side validation and loading state on submit
    if (loginForm) {
        loginForm.addEventListener("submit", (event) => {
            const userId = userIdInput ? userIdInput.value.trim() : "";
            const password = passwordInput ? passwordInput.value : "";

            if (!userId || !password) {
                event.preventDefault();
                if (messageEl) {
                    messageEl.textContent = "Please enter both User ID and Password.";
                    messageEl.className = "text-center mt-3 text-danger";
                }
                return;
            }

            if (messageEl) {
                messageEl.textContent = "";
            }

            if (loginButton) {
                loginButton.disabled = true;
                loginButton.textContent = "Logging in...";
            }
        });
    }

    // Auto-dismiss flash alerts after 5 seconds
    const alerts = document.querySelectorAll(".alert");
    alerts.forEach((alertEl) => {
        setTimeout(() => {
            if (typeof bootstrap !== "undefined" && bootstrap.Alert) {
                const bsAlert = bootstrap.Alert.getOrCreateInstance(alertEl);
                bsAlert.close();
            }
        }, 5000);
    });
});
