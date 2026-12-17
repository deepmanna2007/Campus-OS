// Campus OS — Portal Login Controller

document.addEventListener("DOMContentLoaded", () => {
    const tabs = Array.from(document.querySelectorAll(".role-tab"));
    const panel = document.getElementById("panel-login");
    const roleInput = document.getElementById("role-input");
    const userIdInput = document.getElementById("user-id");
    const passwordInput = document.getElementById("user-password");
    const togglePasswordBtn = document.getElementById("toggle-password");
    const togglePasswordIcon = document.getElementById("toggle-password-icon");
    const submitBtn = document.getElementById("submit-btn");
    const submitBtnLabel = document.getElementById("submit-btn-label");
    const feedback = document.getElementById("login-feedback");

    const activeClasses = [
        "bg-light-surface-container-lowest",
        "text-light-primary-container",
        "shadow-sm",
        "border",
        "border-light-outline-variant/40",
    ];
    const inactiveClasses = [
        "text-light-on-surface-variant",
        "hover:text-light-on-surface",
    ];

    let currentRole = "Student";

    function selectRole(selectedTab) {
        if (!selectedTab) return;

        tabs.forEach((tab) => {
            const isSelected = tab === selectedTab;
            tab.setAttribute("aria-selected", String(isSelected));
            tab.setAttribute("tabindex", isSelected ? "0" : "-1");
            if (isSelected) {
                tab.classList.remove(...inactiveClasses);
                tab.classList.add(...activeClasses);
            } else {
                tab.classList.remove(...activeClasses);
                tab.classList.add(...inactiveClasses);
            }
        });

        currentRole = selectedTab.dataset.role || "Student";
        const roleValue = selectedTab.dataset.roleValue || currentRole.toLowerCase();

        if (roleInput) roleInput.value = roleValue;
        if (userIdInput) {
            userIdInput.placeholder = selectedTab.dataset.placeholder || `Enter ${currentRole} ID or email`;
        }
        if (submitBtnLabel) {
            submitBtnLabel.textContent = `Sign In as ${currentRole}`;
        }
        if (panel) {
            panel.setAttribute("aria-labelledby", selectedTab.id);
        }
        if (feedback) {
            feedback.hidden = true;
        }
    }

    // Initialize role from server-rendered active tab
    const initialRole = (panel?.dataset.initialRole || "student").toLowerCase();
    const initialTab =
        tabs.find((t) => (t.dataset.roleValue || "").toLowerCase() === initialRole) ||
        document.getElementById("tab-student");
    if (initialTab) {
        selectRole(initialTab);
    }

    // Tab click & keyboard navigation (ArrowLeft, ArrowRight, Home, End)
    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => selectRole(tab));
        tab.addEventListener("keydown", (event) => {
            let nextIndex = null;
            if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
            if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
            if (event.key === "Home") nextIndex = 0;
            if (event.key === "End") nextIndex = tabs.length - 1;
            if (nextIndex !== null) {
                event.preventDefault();
                tabs[nextIndex].focus();
                selectRole(tabs[nextIndex]);
            }
        });
    });

    // Toggle password visibility
    if (togglePasswordBtn && passwordInput && togglePasswordIcon) {
        togglePasswordBtn.addEventListener("click", () => {
            const isMasked = passwordInput.type === "password";
            passwordInput.type = isMasked ? "text" : "password";
            togglePasswordIcon.textContent = isMasked ? "visibility_off" : "visibility";
            togglePasswordBtn.setAttribute("aria-label", isMasked ? "Hide password" : "Show password");
            togglePasswordBtn.setAttribute("aria-pressed", String(isMasked));
        });
    }

    // Validate and allow real form submission to Flask /login
    if (panel) {
        panel.addEventListener("submit", (event) => {
            const idValue = userIdInput ? userIdInput.value.trim() : "";
            const passwordValue = passwordInput ? passwordInput.value : "";

            if (!idValue || !passwordValue) {
                event.preventDefault();
                if (feedback) {
                    feedback.hidden = false;
                    feedback.className =
                        "rounded-md px-gutter-md py-2.5 font-body text-body-md bg-light-error-container text-light-on-error-container";
                    feedback.textContent = `Enter both your ${currentRole} ID and password to sign in.`;
                }
                if (!idValue && userIdInput) {
                    userIdInput.focus();
                } else if (passwordInput) {
                    passwordInput.focus();
                }
                return;
            }

            if (feedback) {
                feedback.hidden = false;
                feedback.className =
                    "rounded-md px-gutter-md py-2.5 font-body text-body-md bg-light-secondary-container text-light-on-secondary-container";
                feedback.textContent = `Signing in as ${currentRole}…`;
            }

            if (submitBtn) {
                submitBtn.disabled = true;
            }
        });
    }

    // Dismissible server flash alerts with auto-hide
    document.querySelectorAll(".flash-alert").forEach((alertEl) => {
        const dismissBtn = alertEl.querySelector(".flash-dismiss");
        dismissBtn?.addEventListener("click", () => alertEl.remove());
        setTimeout(() => {
            alertEl.remove();
        }, 6000);
    });
});
