---
version: "alpha"
name: "Fieldwork"
colors:
  primary: "#153f30"
  on-primary: "#faf5e6"
  surface: "#faf5e6"
  on-surface: "#153f30"
  accent: "#c84216"
typography:
  headline:
    fontFamily: "Times New Roman"
    fontSize: "125.28px"
    fontWeight: 400
    lineHeight: "117.763px"
  body:
    fontFamily: "Avenir Next"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: "31px"
  label:
    fontFamily: "Avenir Next"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: "25.5px"
spacing:
  step-1: "6px"
  step-2: "12px"
  step-3: "18px"
  step-4: "20px"
  step-5: "24px"
  step-6: "26px"
  step-7: "28px"
  step-8: "32px"
rounded:
  md: "48px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
  content-panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.on-surface}"
    typography: "{typography.body}"
  accent-rule:
    backgroundColor: "{colors.accent}"
---

# Fieldwork

## Overview

Source page `demo:field`

Logo reference `inline SVG: html:nth-child(1) > body:nth-child(2) > div:nth-child(1) > header:nth-child(1) > div:nth-child(1) > svg:nth-child(1)`. Preserve its proportions and leave clear space around it.

**Verification** · Computed styles only. Inspect the capture before publishing.

## Colors

- Pair **on-primary** (#faf5e6) with **primary** (#153f30) for the main action.
- Set **on-surface** text (#153f30) on the **surface** background (#faf5e6).
- Use **accent** (#c84216) for short rules and small highlights.

## Typography

- **headline** · Times New Roman, 125.28px, weight 400, line height 117.763px
- **body** · Avenir Next, 20px, weight 400, line height 31px
- **label** · Avenir Next, 17px, weight 600, line height 25.5px

## Layout

Use the spacing scale (6px, 12px, 18px, 20px, 24px, 26px, 28px, 32px). Keep a label closer to its field than to the next group.

## Shapes

Use 48px corners for buttons and matching controls.

## Voice & Content Strategy

**Tone** · Use the page headline as a tone reference: “Print with wildflowers.”

Sample headline · “Print with wildflowers.”

## Components

Use the label style for the primary button. Sample action · “Plan your visit” Place supporting copy on the content panel in the body style.

## Do's and Don'ts

**Brand guidance** · Use primary for actions, accent for detail and on-surface for text. Match the measured label style.

Check that regular text reaches 4.5:1 contrast. Avoid relying on color alone to indicate a selection.
