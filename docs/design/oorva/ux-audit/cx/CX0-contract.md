# WP-CX0 contract: shared UI opt-ins (`oorva_cx_foundations`)

Branch `lane/ux-cx0`. Findings: T2 base for A-05, A-06, C-02, D-03, D-07, G-01 (docs/22). Wave 2 screens use these props; they do not edit `app/src/components/ui/*`.

## Rule

**Default ON (Oorva is final).** `oorva_cx_foundations` and the nine other `oorva_cx_*` switches (migration `0157_cx_switches.sql`) are registered with `enabled = true` and parent `oorva_brand`, so the effective value is ON whenever `oorva_brand` is ON, and OFF when `oorva_brand` is OFF. **Kill switch:** an admin turns a switch OFF (`admin_set_feature('<key>', false)`) to restore the previous layout for that package; the components below then render exactly as before.

Every new prop is **opt-in at the component level and defaults to today's behaviour**. A screen passes `cx` only when `oorva_brand` AND `oorva_cx_foundations` are ON:

```tsx
const branded = useFeature('oorva_brand');
const cx = branded && useFeature('oorva_cx_foundations');
// <Header cx={cx} subtitle="…" />  <ListItem cx={cx} subtitleLines={4} …/>  <Button cx={cx} …/>
```

With `cx` omitted or `false` the rendered tree is identical to before (Pass A unchanged). The line-count props are ignored unless `cx` is `true`, so passing them ungated is also safe. There is no context and no hook: the primitives stay callable as plain functions in tests.

## Props

| Component (file) | New prop | Type, default | When `cx` is true |
|---|---|---|---|
| `Header` (`ui/Screen.tsx`) | `cx` | `boolean`, off | Enables the props below |
| | `subtitleLines` | `number`, `2` | Subtitle wraps up to N lines (legacy: always 1). `0` = no limit |
| | `titleLines` | `number`, `1` | Title wraps up to N lines (legacy: always 1). Use `2` for long venue or category names at 320 px |
| `ListItem` (`ui/ListItem.tsx`) | `cx` | `boolean`, off | Enables the props below |
| | `titleLines` | `number`, `2` | Title line limit. `0` = no limit |
| | `subtitleLines` | `number`, `2` | Subtitle line limit (G-01 tips: pass `4`). `0` = no limit |
| `Button` (`ui/Button.tsx`) | `cx` | `boolean`, off | Label never clips: icon stays beside the label (no wrap onto its own line), label wraps and is centred, horizontal padding is at most 12, vertical padding 8, `minHeight` unchanged, so the button grows only when the label needs a second line |
| `FooterActions` (`ui/FooterActions.tsx`) | `cx` | `boolean`, off | Forwarded to its primary, secondary and tertiary `Button` |

`StickyFooter` and `Screen` are unchanged. Footers built from `FooterActions` pass `cx` there; footers that render `Button` directly pass `cx` to each `Button`.

## Not covered here (needs a file outside this WP)

- `components/market/PriceFooter.tsx` spreads `cta` into `Button`, but its `cta` type has no `cx`. To fit its label, the owner of that file adds `cx?: boolean` to `cta` (the spread then forwards it) and passes it from the screen. D-03's hidden "Price" caption with no value is also in that file.
- `ListItem` row `value` stays one line; D-07 (time values wrapping) is a screen-level compact field.
- Chips such as "Required" / "Recommended" (G-01) are the consuming screen's change; `Badge`/`Chip` already exist in `ui/Badge.tsx`.

## Tests

`ui/__tests__/cxFoundations.test.tsx` covers the OFF-identical and ON paths for `Header`, `ListItem`, `Button` and `FooterActions`.
