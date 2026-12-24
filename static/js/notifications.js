// Campus OS — Unread Nav Badge Sync (Student Notices & Faculty Admin Notices)

(function () {
    let notifItems = [];

    function updateNavBadges() {
        const unreadForNoticesNav = notifItems.filter(
            (n) =>
                !n.is_read &&
                (n.category === "notice" || n.category === "timetable" || n.category === "exam_routine")
        ).length;

        ["noticeCountBadge", "adminNoticeBadge"].forEach((id) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (unreadForNoticesNav > 0) {
                el.hidden = false;
                el.textContent = String(unreadForNoticesNav);
            } else {
                el.hidden = true;
                el.textContent = "0";
            }
        });
    }

    async function fetchNotifications() {
        const hasNavBadge = Boolean(
            document.getElementById("noticeCountBadge") || document.getElementById("adminNoticeBadge")
        );
        if (!hasNavBadge) return;
        try {
            const res = await fetch("/api/notifications", {
                headers: { "Content-Type": "application/json" },
            });
            if (!res.ok) return;
            const data = await res.json();
            notifItems = data.notifications || [];
            updateNavBadges();
        } catch {
            // Silent fail on transient network issues
        }
    }

    window.refreshCampusNotifications = fetchNotifications;

    document.addEventListener("DOMContentLoaded", () => {
        const hasNavBadge = Boolean(
            document.getElementById("noticeCountBadge") || document.getElementById("adminNoticeBadge")
        );
        if (!hasNavBadge) return;

        fetchNotifications();

        setInterval(() => {
            if (!document.hidden) {
                fetchNotifications();
            }
        }, 45000);
    });
})();
