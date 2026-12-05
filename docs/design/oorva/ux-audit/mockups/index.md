# UX audit mockups (WP1)

Static HTML mockups for the doc 20 redesign, at 390 px mobile width. Each file has a red `.issue` callout that names the UX issue IDs it addresses.

Shared styles: `mockup.css` (direction D tokens from `docs/design/oorva/colours/design-tokens.json`; palette cross-checked against `app/src/branding/defaults.ts`).

Each screen has a PNG next to its HTML (`NN-name.png`, 390×844, device scale 1), rendered with headless Chrome at 390×844.

Re-render manually after editing any HTML (run from the repo root, with Chrome installed; the workflow was removed so it does not land on main):

```powershell
$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$dir = "docs\design\oorva\ux-audit\mockups"
Get-ChildItem "$dir\*.html" | ForEach-Object {
  & $chrome --headless=new --no-sandbox --disable-gpu --no-first-run --hide-scrollbars `
    --user-data-dir="$env:TEMP\chrome-mockups" --window-size=390,844 --force-device-scale-factor=1 `
    "--screenshot=$(Resolve-Path $dir)\$($_.BaseName).png" "file:///$(Resolve-Path $_.FullName)"
}
```

On Linux or CI, use `google-chrome` instead of the path above. Local headless Edge hung on the authoring machine, so do not rely on it.

## Provenance

- Screens 1–8 map to the section 5 screen specs in doc 20.
- Screens 9–13 are proposals of this WP. Doc 20 §5 has no spec for them.
- Copy comes from the app source (`app/src/i18n/en.ts`, `HomeV2.tsx`, `SportsIndexScreen.tsx`, `ProviderDashboardView.tsx`, `AuthLoginScreen.tsx`, `AuthVerifyScreen.tsx`, `AuthRoleScreen.tsx`). Brand name is "Oorva" per UX-BRAND-001.
- Names, prices, ratings, locations and counts in the mockups are invented sample data.

## Screens

| # | File | Source | Doc 20 issue IDs | Provenance |
|---|------|--------|------------------|------------|
| 1 | `01-home.html` | Home (`HomeV2.tsx`) | UX-CUST-001, UX-CUST-002, UX-CUST-003, UX-NAV-001 | §5 spec |
| 2 | `02-home-services-category.html` | Home services category | UX-CUST-004, UX-CUST-009, UX-SYS-003 | §5 spec |
| 3 | `03-sports.html` | Sports index (`SportsIndexScreen.tsx`) | UX-CUST-005, UX-CUST-006, UX-CUST-007 | §5 spec |
| 4 | `04-provider-dashboard.html` | Provider dashboard (`ProviderDashboardView.tsx`) | UX-PERF-001, UX-PRO-003, UX-PRO-004, UX-PRO-008 | §5 spec |
| 5 | `05-services-and-skills.html` | Provider services and skills | UX-PRO-001, UX-PRO-002, UX-PRO-005 | §5 spec |
| 6 | `06-provider-profile-me.html` | Provider profile / Me | UX-PRO-010, UX-PRO-007, UX-NAV-002 | §5 spec |
| 7 | `07-provider-reviews.html` | Provider reviews | UX-PRO-006 | §5 spec |
| 8 | `08-login.html` | Login (`AuthLoginScreen.tsx`) | UX-AUTH-001, UX-NAV-001, UX-BRAND-001 | §5 spec |
| 9 | `09-otp.html` | OTP verify (`AuthVerifyScreen.tsx`) | UX-AUTH-002, UX-AUTH-003, UX-NAV-003 | Proposal |
| 10 | `10-admin-landing.html` | Admin landing | UX-ADM-001, UX-PERF-001, UX-SYS-004 | Proposal |
| 11 | `11-role-selection.html` | Role selection (`AuthRoleScreen.tsx`) | UX-NAV-001, UX-BRAND-001 | Proposal |
| 12 | `12-refresh-and-focus-states.html` | Refresh and focus states | UX-PERF-002, UX-CUST-007 | Proposal |
| 13 | `13-system-components.html` | Shared components | UX-SYS-001, UX-SYS-002, UX-SYS-005, UX-SYS-006 | Proposal |

Note: doc 20 §5 specifies only 8 screens, so the issue mapping for screens 9–13 is a proposal for review.
