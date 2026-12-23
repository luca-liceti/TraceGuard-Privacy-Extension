/**
 * =============================================================================
 * TAILWIND CSS CONFIGURATION - Design System Setup
 * =============================================================================
 *
 * WHAT THIS FILE DOES:
 * Tailwind CSS is a utility-first CSS framework. This config customizes
 * Tailwind for TraceGuard's design system - colors, spacing, etc.
 *
 * KEY SETTINGS:
 * - darkMode: Uses CSS class to toggle dark mode (not system preference)
 * - content: Tells Tailwind which files to scan for class names
 * - theme.extend: Adds custom design tokens (colors, border radius, etc.)
 *
 * CSS VARIABLES:
 * Most colors reference CSS variables (like var(--primary)) defined in
 * globals.css. This allows the theme to change dynamically for dark mode.
 * Tokens without channel variables use color-mix so opacity modifiers like
 * bg-background/95 and ring-ring/40 still work and keep any alpha the token
 * already carries (for example the translucent dark border).
 *
 * DESIGN TOKENS:
 * - primary: Main brand color (used for buttons, links)
 * - secondary: Supporting color
 * - muted: Subdued elements (disabled states, backgrounds)
 * - destructive: Danger/warning color (delete buttons)
 * - info: Informational accent
 * - overlay: Dialog, sheet, and alert scrim
 * - sidebar: Special colors for the navigation sidebar
 * - chart: Colors for data visualization charts
 *
 * PLUGINS:
 * - tailwindcss-animate: Adds animation utilities for smooth transitions
 * =============================================================================
 */
/** @type {import('tailwindcss').Config} */

// Wraps a CSS color variable so Tailwind's /opacity modifiers work on it.
// Chrome 114+ supports color-mix, which matches the extension minimum version.
const withOpacity = (variable) =>
	`color-mix(in oklab, var(${variable}) calc(<alpha-value> * 100%), transparent)`

module.exports = {
	darkMode: ["class"],
	content: [
		'./src/**/*.{ts,tsx,js,jsx}',
	],
	theme: {
    	extend: {
    		fontFamily: {
    			sans: ['Inter', 'sans-serif'],
    			serif: ['Inter', 'sans-serif'],
    			mono: ['Inter', 'monospace'],
    		},
    		borderRadius: {
    			lg: 'var(--radius)',
    			md: 'calc(var(--radius) - 2px)',
    			sm: 'calc(var(--radius) - 4px)'
    		},
    		colors: {
    			background: withOpacity('--background'),
    			foreground: withOpacity('--foreground'),
    			card: {
    				DEFAULT: withOpacity('--card'),
    				foreground: withOpacity('--card-foreground')
    			},
    			popover: {
    				DEFAULT: withOpacity('--popover'),
    				foreground: withOpacity('--popover-foreground')
    			},
    			primary: {
    				DEFAULT: 'oklch(var(--primary-ch) / <alpha-value>)',
    				foreground: withOpacity('--primary-foreground')
    			},
    			secondary: {
    				DEFAULT: withOpacity('--secondary'),
    				foreground: withOpacity('--secondary-foreground')
    			},
    			muted: {
    				DEFAULT: 'oklch(var(--muted-ch) / <alpha-value>)',
    				foreground: withOpacity('--muted-foreground')
    			},
    			accent: {
    				DEFAULT: withOpacity('--accent'),
    				foreground: withOpacity('--accent-foreground')
    			},
    			destructive: {
    				DEFAULT: 'oklch(var(--destructive-ch) / <alpha-value>)',
    				foreground: withOpacity('--destructive-foreground')
    			},
    			success: {
    				DEFAULT: 'oklch(var(--success-ch) / <alpha-value>)',
    				foreground: withOpacity('--success-foreground')
    			},
    			warning: {
    				DEFAULT: 'oklch(var(--warning-ch) / <alpha-value>)',
    				mark: withOpacity('--warning-mark'),
    				foreground: withOpacity('--warning-foreground')
    			},
    			alert: {
    				DEFAULT: 'oklch(var(--alert-ch) / <alpha-value>)',
    				foreground: withOpacity('--alert-foreground')
    			},
    			info: 'oklch(var(--info-ch) / <alpha-value>)',
    			border: withOpacity('--border'),
    			input: withOpacity('--input'),
    			ring: withOpacity('--ring'),
    			overlay: withOpacity('--overlay'),
    			chart: {
    				'1': withOpacity('--chart-1'),
    				'2': withOpacity('--chart-2'),
    				'3': withOpacity('--chart-3'),
    				'4': withOpacity('--chart-4'),
    				'5': withOpacity('--chart-5')
    			},
    			sidebar: {
    				DEFAULT: withOpacity('--sidebar-background'),
    				foreground: withOpacity('--sidebar-foreground'),
    				primary: withOpacity('--sidebar-primary'),
    				'primary-foreground': withOpacity('--sidebar-primary-foreground'),
    				accent: withOpacity('--sidebar-accent'),
    				'accent-foreground': withOpacity('--sidebar-accent-foreground'),
    				border: withOpacity('--sidebar-border'),
    				ring: withOpacity('--sidebar-ring')
    			}
    		},
    		keyframes: {
    			'accordion-down': {
    				from: {
    					height: '0'
    				},
    				to: {
    					height: 'var(--radix-accordion-content-height)'
    				}
    			},
    			'accordion-up': {
    				from: {
    					height: 'var(--radix-accordion-content-height)'
    				},
    				to: {
    					height: '0'
    				}
    			}
    		},
    		animation: {
    			'accordion-down': 'accordion-down 0.2s ease-out',
    			'accordion-up': 'accordion-up 0.2s ease-out'
    		}
    	}
    },
	plugins: [
		require("tailwindcss-animate"),
		require("@tailwindcss/container-queries")
	],
}
