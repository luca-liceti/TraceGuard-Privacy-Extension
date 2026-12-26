import React, { createContext, useCallback, useContext, useMemo, useRef, useState, ReactNode } from "react"


interface SettingsContextType {
    isSettingsOpen: boolean
    setSettingsOpen: (isOpen: boolean, returnFocus?: HTMLElement | null) => void
    /** Returns the element that opened Settings so the dialog can refocus it. */
    restoreSettingsFocus: () => HTMLElement | null
    activeTab: string
    setActiveTab: (tab: string) => void
}

const SettingsContext = createContext<SettingsContextType>({
    isSettingsOpen: false,
    setSettingsOpen: () => {},
    restoreSettingsFocus: () => null,
    activeTab: "appearance",
    setActiveTab: () => {},
})

export function SettingsProvider({ children }: { children: ReactNode }) {
    const [isSettingsOpen, setSettingsOpenState] = useState(false)
    const [activeTab, setActiveTab] = useState("appearance")
    const returnFocusRef = useRef<HTMLElement | null>(null)

    const setSettingsOpen = useCallback((isOpen: boolean, returnFocus?: HTMLElement | null) => {
        if (isOpen) {
            const active = returnFocus
                ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
            returnFocusRef.current = active && active !== document.body ? active : null
        }
        setSettingsOpenState(isOpen)
    }, [])

    const restoreSettingsFocus = useCallback(() => {
        const element = returnFocusRef.current
        returnFocusRef.current = null
        return element && element.isConnected ? element : null
    }, [])

    const value = useMemo(
        () => ({ isSettingsOpen, setSettingsOpen, restoreSettingsFocus, activeTab, setActiveTab }),
        [isSettingsOpen, setSettingsOpen, restoreSettingsFocus, activeTab]
    )

    return (
        <SettingsContext.Provider value={value}>
            {children}
        </SettingsContext.Provider>
    )
}

export const useSettingsModal = () => useContext(SettingsContext)
