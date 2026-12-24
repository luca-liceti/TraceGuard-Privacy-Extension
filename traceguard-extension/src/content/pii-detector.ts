/**
 * =============================================================================
 * PII DETECTOR - Watching for Personal Information Entry
 * =============================================================================
 * 
 * WHAT THIS FILE DOES:
 * This file monitors sensitive input fields on webpages to detect when you
 * enter personal information (PII = Personally Identifiable Information).
 * 
 * IMPORTANT PRIVACY PROMISE:
 * We NEVER read or store what you actually type! We only detect THAT you typed
 * something in a sensitive field, not WHAT you typed. For example:
 * - ✅ We know: "User typed something in a password field on amazon.com"
 * - ❌ We DON'T know: "User typed 'MySecretPassword123'"
 * 
 * HOW IT WORKS:
 * 1. The analyzer finds sensitive input fields (password, email, credit card)
 * 2. This module attaches "input" listeners to those fields
 * 3. When you type in a field, we notify the background script
 * 4. The background script updates your privacy score accordingly
 * 5. When you leave the page, we clean up all the listeners
 * 
 * WHY THIS MATTERS:
 * Entering personal info on risky websites is a privacy concern. By tracking
 * this (without seeing your actual data), we can:
 * - Warn you when you're about to enter data on an unsafe site
 * - Track which sites have received your information
 * - Adjust your privacy score based on your data exposure
 * =============================================================================
 */

import { logEvent } from '../lib/diagnostics';

// =============================================================================
// TYPE DEFINITIONS
// =============================================================================

/**
 * Represents a sensitive input field on the page that we should monitor.
 */
interface SensitiveField {
    element: HTMLInputElement | HTMLTextAreaElement;  // The HTML input element
    type: string;                                      // What kind of field
    sensitivity: 'HIGH' | 'MEDIUM' | 'LOW';           // How sensitive is this?
}

/**
 * Data sent to the background script when PII entry is detected.
 * IMPORTANT: We send the field TYPE, not the field VALUE!
 */
interface PIIEvent {
    timestamp: number;                     // When the event happened
    site: string;                          // The website domain
    fieldType: string;                     // Type of field (password, text, etc.)
    sensitivity: 'HIGH' | 'MEDIUM' | 'LOW'; // How sensitive is this data?
    pageContext: {                         // Page structure, for expected-use exemptions
        isLoginPage: boolean;              // Page has a password field (login/sign-up)
        isCheckoutPage: boolean;           // Page has a payment field (checkout)
    };
}

/**
 * Page-structure context computed by the analyzer and used by the background
 * worker to exempt expected-use PII entry (login, checkout) from penalties.
 */
export interface PageContext {
    isLoginPage: boolean;
    isCheckoutPage: boolean;
}

class PIIDetector {
    private monitoredFields: Map<string, {
        element: HTMLElement;
        sensitivity: 'HIGH' | 'MEDIUM' | 'LOW';
        handler: EventListener;
        triggered: boolean;
    }>;

    private pageContext: PageContext = { isLoginPage: false, isCheckoutPage: false };
    private fieldSequence = 0;

    constructor() {
        this.monitoredFields = new Map();
    }

    // Start monitoring sensitive fields
    startMonitoring(
        sensitiveFields: { high: SensitiveField[]; medium: SensitiveField[]; low: SensitiveField[] },
        pageContext?: PageContext
    ) {
        this.pageContext = pageContext || { isLoginPage: false, isCheckoutPage: false };

        // Clear stale listeners first: SPAs re-render fields without firing
        // beforeunload, and a fresh element with a colliding fieldId must not be
        // skipped while its detached predecessor leaks a listener.
        this.stopMonitoring();

        // Monitor HIGH sensitivity fields
        sensitiveFields.high.forEach(field => {
            this.attachListener(field.element, 'HIGH', field.type);
        });

        // Monitor MEDIUM sensitivity fields
        sensitiveFields.medium.forEach(field => {
            this.attachListener(field.element, 'MEDIUM', field.type);
        });

        // Monitor LOW sensitivity fields
        sensitiveFields.low.forEach(field => {
            this.attachListener(field.element, 'LOW', field.type);
        });
    }

    private attachListener(element: HTMLInputElement | HTMLTextAreaElement, sensitivity: 'HIGH' | 'MEDIUM' | 'LOW', semanticType: string) {
        // Don't read actual input values - just detect interaction
        const fieldId = this.generateFieldId(element);

        // Skip if already monitoring
        if (this.monitoredFields.has(fieldId)) return;

        const handler = (event: Event) => {
            const target = event.target as HTMLInputElement | HTMLTextAreaElement;
            // Only trigger on actual input (not just focus)
            const fieldData = this.monitoredFields.get(fieldId);
            if (target.value.length > 0 && fieldData && !fieldData.triggered) {
                this.onPIIDetected(element, sensitivity, semanticType);
                fieldData.triggered = true;
            }
        };

        element.addEventListener('input', handler);

        this.monitoredFields.set(fieldId, {
            element: element,
            sensitivity: sensitivity,
            handler: handler,
            triggered: false
        });
    }

    private generateFieldId(element: HTMLInputElement | HTMLTextAreaElement): string {
        // Element names and ids repeat across forms (and can be empty), so a
        // per-element sequence keeps every field's listener key unique.
        this.fieldSequence += 1;
        return `${element.tagName}_${element.name || element.id || 'unnamed'}_${element.type}_${this.fieldSequence}`;
    }

    private onPIIDetected(element: HTMLInputElement | HTMLTextAreaElement, sensitivity: 'HIGH' | 'MEDIUM' | 'LOW', semanticType: string) {
        const domain = window.location.hostname;
        const fieldType = semanticType;

        logEvent('detector', 'debug', 'pii_field_detected', 'Sensitive field detected', { fieldType, sensitivity });

        // Create detection event. The background worker owns the authoritative
        // site WSS (it holds the vault key and decrypted current-site state);
        // the site cache shards are ciphertext here once the vault is set up,
        // so WSS is never derived in the content script.
        const event: PIIEvent = {
            timestamp: Date.now(),
            site: domain,
            fieldType: fieldType,
            sensitivity: sensitivity,
            pageContext: this.pageContext
        };

        // Send to background for UPS calculation.
        //
        // A rejected send used to be an unhandled promise: the record of the
        // exposure simply vanished, which is indistinguishable from the user
        // never having entered anything. The worker can be restarting, which
        // makes the failure transient, so it is logged rather than retried - but
        // it must not be silent, because this message is the only path by which
        // a handover reaches the ledger.
        chrome.runtime.sendMessage({
            type: 'PII_DETECTED',
            data: event
        }).catch((error) => {
            logEvent('content', 'warn', 'pii_detection_send_failed', 'Could not deliver a PII detection to the background worker', {
                error: String(error),
                host: domain,
                fieldType,
                sensitivity,
            });
        });
    }

    // Stop monitoring all fields (e.g., when leaving page)
    stopMonitoring() {
        this.monitoredFields.forEach((data) => {
            data.element.removeEventListener('input', data.handler);
        });
        this.monitoredFields.clear();
    }
}

// Export singleton instance
export const piiDetector = new PIIDetector();
