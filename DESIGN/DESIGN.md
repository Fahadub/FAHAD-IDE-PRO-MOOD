---
name: Earthy Organic Master
colors:
  surface: '#fff8f3'
  surface-dim: '#e0d9d3'
  surface-bright: '#fff8f3'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#faf2ec'
  surface-container: '#f4ede6'
  surface-container-high: '#eee7e1'
  surface-container-highest: '#e8e1db'
  on-surface: '#1e1b17'
  on-surface-variant: '#54433d'
  inverse-surface: '#33302c'
  inverse-on-surface: '#f7efe9'
  outline: '#87736c'
  outline-variant: '#dac1b9'
  surface-tint: '#94492c'
  primary: '#91472a'
  on-primary: '#ffffff'
  primary-container: '#af5e3f'
  on-primary-container: '#fffbff'
  inverse-primary: '#ffb59b'
  secondary: '#52634a'
  on-secondary: '#ffffff'
  secondary-container: '#d2e6c5'
  on-secondary-container: '#56674e'
  tertiary: '#685a42'
  on-tertiary: '#ffffff'
  tertiary-container: '#817359'
  on-tertiary-container: '#fffbff'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#ffdbcf'
  primary-fixed-dim: '#ffb59b'
  on-primary-fixed: '#380d00'
  on-primary-fixed-variant: '#763217'
  secondary-fixed: '#d5e8c8'
  secondary-fixed-dim: '#b9ccad'
  on-secondary-fixed: '#101f0b'
  on-secondary-fixed-variant: '#3b4b33'
  tertiary-fixed: '#f3e0c2'
  tertiary-fixed-dim: '#d6c4a7'
  on-tertiary-fixed: '#241a07'
  on-tertiary-fixed-variant: '#51452f'
  background: '#fff8f3'
  on-background: '#1e1b17'
  surface-variant: '#e8e1db'
typography:
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 56px
    fontWeight: '700'
    lineHeight: 64px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: '700'
    lineHeight: 36px
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '400'
    lineHeight: 28px
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '600'
    lineHeight: 20px
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.02em
rounded:
  sm: 0.5rem
  DEFAULT: 1rem
  md: 1.5rem
  lg: 2rem
  xl: 3rem
  full: 9999px
spacing:
  base: 8px
  xs: 4px
  sm: 12px
  md: 24px
  lg: 48px
  xl: 80px
  gutter: 24px
  margin-mobile: 16px
  margin-desktop: 64px
---

## Brand & Style

This design system is rooted in the "Versatile Master System" but re-imagined through an organic, tactile lens. The brand personality is grounded, warm, and approachable, designed to evoke the serenity of the natural world while maintaining high-performance digital utility. It targets wellness, lifestyle, and high-end sustainable commerce platforms.

The design style is a hybrid of **Soft Minimalism** and **Tactile Modernism**. It avoids the clinical coldness of standard SaaS interfaces by utilizing a palette of terracotta and sage. Interfaces should feel breathable, using generous whitespace and extremely soft, rounded geometry to mimic organic forms. The emotional response is one of calm reliability and environmental harmony.

## Colors

The palette is built upon an Earthy & Organic foundation, preserving a full 200-step color scale for nuanced UI layering.

- **Primary (Terracotta):** A warm, clay-inspired hue used for primary actions and brand emphasis.
- **Secondary (Sage Green):** A desaturated, natural green used for success states, secondary accents, and leaf-like highlights.
- **Tertiary (Sand):** A soft, buff tone used for subtle backgrounds, containers, and low-contrast surface divisions.
- **Neutral (Charcoal Earth):** A warm, very dark brown-grey instead of pure black, ensuring text remains legible but soft on the eyes.

The system utilizes a "Sand" base for the background (`#FCF9F5`) to reduce eye strain and provide a papery, organic feel.

## Typography

This design system uses **Plus Jakarta Sans** exclusively to maintain a soft, modern, and welcoming aesthetic. The typeface's wide apertures and rounded terminals perfectly complement the organic color palette.

- **Headlines:** Set with slightly tighter letter spacing and bold weights to create a strong visual anchor.
- **Body Text:** Optimized for readability with a generous line height (1.5x) to ensure the interface feels airy.
- **Labels:** Used for buttons and small metadata, utilizing semi-bold weights for clear hierarchy without the need for high-contrast colors.

## Layout & Spacing

The layout philosophy follows a **Fluid Grid** model with a focus on expansive margins to reinforce the "Organic" brand pillar.

- **Rhythm:** An 8px base unit drives all spatial decisions.
- **Grid:** A 12-column layout on desktop, transitioning to a 4-column layout on mobile.
- **Adaptive Behavior:** On mobile, margins shrink to 16px to maximize content area, while desktop layouts embrace large "Safe Areas" of up to 64px to create a sense of luxury and calm.
- **Containers:** Elements are often grouped in soft-edged containers with `md` (24px) padding to ensure no element feels cramped.

## Elevation & Depth

Depth in this design system is achieved through **Ambient Shadows** and **Tonal Layers**. We avoid harsh dropshadows in favor of "Soft Glows."

- **Shadow Character:** Shadows use the Primary (Terracotta) or Neutral (Earth) color as a tint, with high blur radii (20px+) and very low opacity (8-12%). This makes cards look as if they are floating gently above a soft surface.
- **Layering:** Backgrounds use the lightest Sand tint. Level 1 surfaces (cards) use pure white or a slightly lighter Sand. Level 2 surfaces (modals) use the same color but with a more pronounced ambient shadow.
- **Transition:** Depth changes should feel fluid. Hover states should slightly increase the shadow spread rather than just changing the color.

## Shapes

The shape language is defined by **Extreme Roundedness (Round Full)**. 

- **Corners:** Almost all interactive elements—buttons, inputs, and tags—utilize a pill-shaped or highly rounded radius (minimum 16px). 
- **Icons:** Should feature rounded caps and joins to align with the typography and container geometry.
- **Visual Metaphor:** The goal is to eliminate sharp "stabbing" points in the UI, creating an environment that feels safe and natural.

## Components

- **Buttons:** Primary buttons are pill-shaped, using the Terracotta primary color with white text. Secondary buttons use a Sage Green outline or a soft Sand fill.
- **Input Fields:** Fields use a 1px border in a light Sand-Neutral mix. On focus, the border thickens slightly and transitions to Sage Green with a soft glow.
- **Cards:** Elevated with soft ambient shadows. Corner radius is set to `rounded-xl` (48px) for large containers to mimic smooth stones or organic pods.
- **Chips/Tags:** Always pill-shaped. Use Sage Green for "positive" or "active" states and Terracotta for "urgent" or "primary" highlights.
- **Progress Bars:** Use thick, rounded tracks (8px height) with the secondary Sage color to represent growth and completion.
- **Lists:** Items are separated by soft, low-contrast Sand lines, with generous vertical padding to maintain the "airy" feel of the system.