# EMIDCO / EMCORE Corporate Color Palette

## 1. Overview

This palette is based on the visual identity of the EMIDCO logo and is intended for use across:

- Exhibition landing pages
- Interactive dashboards
- Kiosk interfaces
- Presentation screens
- Data visualization
- Printed booth material
- Digital product interfaces

The palette combines the company's recognizable green with neutral grays suitable for enterprise and mining-oriented interfaces.

---

## 2. Core Brand Colors

| Token | Color Name | HEX | Suggested Usage |
|---|---|---:|---|
| `brand-primary` | Primary Green | `#97C93D` | Main brand accent, primary CTA, active navigation, important highlights |
| `brand-primary-dark` | Dark Green | `#6EA52B` | Hover states, selected items, stronger accents, chart emphasis |
| `brand-primary-light` | Light Green | `#B8D96A` | Soft highlights, secondary accents, backgrounds, subtle data states |
| `neutral-dark` | Dark Gray | `#4E4E50` | Main text, dark surfaces, headers, structural UI elements |
| `neutral-mid` | Medium Gray | `#8F8F92` | Secondary text, borders, muted labels, inactive UI |
| `neutral-light` | Light Gray | `#D4D4D6` | Light surfaces, dividers, disabled states, subtle backgrounds |

---

## 3. Recommended UI Roles

### Primary Action

Use `#97C93D` for:

- Primary buttons
- Active states
- Main call-to-action elements
- Key KPI emphasis
- Selected navigation
- Important interaction cues

### Strong Brand Accent

Use `#6EA52B` for:

- Hover states
- Active filters
- Selected tabs
- Strong chart lines
- Secondary button emphasis

### Soft Accent

Use `#B8D96A` for:

- Light badges
- Soft chart fills
- Highlighted cards
- Subtle section backgrounds
- Secondary visual emphasis

### Primary Neutral

Use `#4E4E50` for:

- Main text
- Dashboard surfaces
- Headings
- Iconography
- Structural components

### Secondary Neutral

Use `#8F8F92` for:

- Secondary labels
- Metadata
- Inactive items
- Borders
- Supporting information

### Light Neutral

Use `#D4D4D6` for:

- Dividers
- Disabled elements
- Light card backgrounds
- Secondary borders
- Low-priority surfaces

---

## 4. Dark Exhibition / Dashboard Theme

For the interactive expo landing page, the recommended theme is a dark industrial interface with EMIDCO green as the main accent.

### Suggested Dark Theme Extension

| Token | HEX | Purpose |
|---|---:|---|
| `bg-page` | `#111315` | Main page background |
| `bg-surface` | `#1A1D1F` | Cards and dashboard surfaces |
| `bg-surface-elevated` | `#24282B` | Elevated panels / overlays |
| `text-primary` | `#F4F5F2` | Main text on dark background |
| `text-secondary` | `#A9ACAD` | Secondary text |
| `border-subtle` | `#353A3D` | Subtle panel borders |
| `brand-primary` | `#97C93D` | Main interactive accent |
| `brand-primary-dark` | `#6EA52B` | Hover / pressed state |
| `brand-primary-light` | `#B8D96A` | Soft highlight |

> The additional dark-theme colors above are UI support colors and are not part of the original logo palette.

---

## 5. Data Status Colors

Brand colors should remain distinct from operational status colors.

Recommended semantic roles:

| Status | Suggested Color | Usage |
|---|---|---|
| Normal / Active | `#97C93D` | Healthy active state |
| Validated | `#6EA52B` | Confirmed / verified information |
| Unknown / Missing | `#8F8F92` | Missing reports, unknown hours, unavailable values |
| Disabled / Inactive | `#D4D4D6` | Disabled controls or unavailable elements |
| Warning | Amber | Items requiring attention |
| Critical | Red | Genuine critical states only |

### Important Rule

**Missing data must not be represented as zero.**

Recommended visual language:

- `●` Recorded value
- `○` Explicit zero
- `···` Missing / unknown
- `⚠` Requires review
- `✓` Validated

---

## 6. Data Visualization Guidance

### Recommended Order of Use

For charts, prioritize:

1. `#97C93D` — primary data series
2. `#6EA52B` — secondary data series
3. `#B8D96A` — tertiary / soft series
4. `#8F8F92` — unknown / invalid / comparison data
5. `#D4D4D6` — inactive / historical context

Avoid assigning many arbitrary colors to charts.

Color should communicate meaning, not decoration.

### Example

For drilling shift charts:

- Day Shift → `#97C93D`
- Night Shift → `#6EA52B`
- Unknown / Invalid Shift → `#8F8F92`
- Missing Report → dashed line / no fill
- Explicit Zero → hollow marker

---

## 7. Contrast & Accessibility

- Use white or near-white text on dark backgrounds.
- Do not use the primary green for long paragraphs.
- Green should mainly indicate interaction, emphasis, or data state.
- Maintain strong contrast between text and background.
- Do not rely on color alone for status communication.
- Combine status color with icons, labels, patterns, or line styles.

---

## 8. CSS Variables

```css
:root {
  /* Brand */
  --emidco-green: #97C93D;
  --emidco-green-dark: #6EA52B;
  --emidco-green-light: #B8D96A;

  /* Neutral */
  --emidco-gray-dark: #4E4E50;
  --emidco-gray-mid: #8F8F92;
  --emidco-gray-light: #D4D4D6;

  /* Dark UI support */
  --bg-page: #111315;
  --bg-surface: #1A1D1F;
  --bg-surface-elevated: #24282B;
  --text-primary: #F4F5F2;
  --text-secondary: #A9ACAD;
  --border-subtle: #353A3D;
}
```

---

## 9. Tailwind Theme Example

```css
@theme {
  --color-emidco-500: #97C93D;
  --color-emidco-600: #6EA52B;
  --color-emidco-300: #B8D96A;

  --color-neutral-800: #4E4E50;
  --color-neutral-500: #8F8F92;
  --color-neutral-300: #D4D4D6;

  --color-page: #111315;
  --color-surface: #1A1D1F;
  --color-surface-elevated: #24282B;
}
```

---

## 10. Recommended Visual Balance

For the expo dashboard / live landing page:

- **65–75%** dark neutral surfaces
- **15–20%** white / light text and supporting neutrals
- **5–10%** EMIDCO green accents
- **<5%** warning / critical semantic colors

The green should feel intentional and premium rather than being used across every component.

---

## 11. Design Principle

> **Industrial, credible, data-driven, and distinctly EMIDCO.**

The interface should feel like an operational mining platform, not a generic SaaS dashboard.

Use the organizational green to guide attention, while dark neutral surfaces provide the visual foundation for charts, operational data, and real-time content.
