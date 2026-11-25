// Campus OS — Single-Page Homepage Interactions

document.addEventListener("DOMContentLoaded", () => {
    const navLinks = document.querySelectorAll(".navbar-nav .nav-link");
    const sections = document.querySelectorAll("main section[id]");
    const navbarCollapse = document.getElementById("mainNavbar");

    // 1. Update active nav link while scrolling
    const setActiveNavLink = (sectionId) => {
        navLinks.forEach((link) => {
            const isMatch = link.getAttribute("href") === `#${sectionId}`;
            link.classList.toggle("active", isMatch);
        });
    };

    const updateActiveOnScroll = () => {
        const scrollPosition = window.scrollY + 120;
        let currentId = "home";

        sections.forEach((section) => {
            if (scrollPosition >= section.offsetTop) {
                currentId = section.id;
            }
        });

        setActiveNavLink(currentId);
    };

    window.addEventListener("scroll", updateActiveOnScroll, { passive: true });
    updateActiveOnScroll();

    // 2. Collapse mobile navbar after clicking a section link
    navLinks.forEach((link) => {
        link.addEventListener("click", () => {
            if (navbarCollapse && navbarCollapse.classList.contains("show")) {
                if (typeof bootstrap !== "undefined" && bootstrap.Collapse) {
                    const collapseInstance = bootstrap.Collapse.getOrCreateInstance(navbarCollapse);
                    collapseInstance.hide();
                }
            }
        });
    });

    // 3. Role Feature Tabs (Admin / Faculty / Student)
    const roleTabButtons = document.querySelectorAll(".role-tab-btn");
    const featurePanels = document.querySelectorAll(".feature-panel");

    const activateRoleTab = (role) => {
        roleTabButtons.forEach((btn) => {
            const isSelected = btn.dataset.role === role;
            btn.classList.toggle("active", isSelected);
            btn.setAttribute("aria-selected", String(isSelected));
        });

        featurePanels.forEach((panel) => {
            const isTarget = panel.id === `panel-${role}`;
            panel.hidden = !isTarget;
            panel.classList.toggle("active", isTarget);
        });
    };

    roleTabButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            activateRoleTab(btn.dataset.role);
        });
    });

    // Allow hero role quick-links to jump to #features and select that role tab
    const roleJumpLinks = document.querySelectorAll(".role-jump");
    roleJumpLinks.forEach((link) => {
        link.addEventListener("click", () => {
            const role = link.dataset.role;
            if (role) {
                activateRoleTab(role);
            }
        });
    });

    // 4. Contact Form client-side validation & feedback
    const contactForm = document.getElementById("contactForm");
    const contactStatus = document.getElementById("contactStatus");

    if (contactForm && contactStatus) {
        contactForm.addEventListener("submit", (event) => {
            event.preventDefault();

            const name = document.getElementById("contactName")?.value.trim() || "";
            const email = document.getElementById("contactEmail")?.value.trim() || "";
            const subject = document.getElementById("contactSubject")?.value.trim() || "";
            const message = document.getElementById("contactMessage")?.value.trim() || "";

            if (!name || !email || !subject || !message) {
                contactStatus.textContent = "Please fill out all fields.";
                contactStatus.className = "small text-danger fw-semibold";
                return;
            }

            if (!email.includes("@")) {
                contactStatus.textContent = "Please enter a valid email address.";
                contactStatus.className = "small text-danger fw-semibold";
                return;
            }

            contactStatus.textContent = "Thank you! Your message has been recorded.";
            contactStatus.className = "small text-success fw-semibold";
            contactForm.reset();
        });
    }
});
