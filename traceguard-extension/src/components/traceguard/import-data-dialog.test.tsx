import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import '@/lib/i18n'
import { ImportDataDialog } from './import-data-dialog'

const importAllData = vi.hoisted(() => vi.fn(async () => ['state']))
const toastAdd = vi.hoisted(() => vi.fn())

vi.mock('@/lib/export', () => ({
    importAllData,
    MAX_BACKUP_BYTES: 50 * 1024 * 1024,
}))
vi.mock('@/components/ui/toast', () => ({
    toast: { add: toastAdd },
}))

function makeFile(name = 'backup.json', text = '{"state":{}}') {
    const file = new File([text], name, { type: 'application/json' })
    Object.defineProperty(file, 'text', { value: vi.fn(async () => text) })
    return file
}

describe('ImportDataDialog', () => {
    beforeEach(() => {
        importAllData.mockClear()
        toastAdd.mockClear()
    })

    it('warns that importing replaces stored data and does not start on file selection', async () => {
        const onOpenChange = vi.fn()
        render(<ImportDataDialog open onOpenChange={onOpenChange} />)

        expect(screen.getByText(/Importing replaces matching stored data/)).toBeInTheDocument()
        const importButton = screen.getByRole('button', { name: 'Import' })
        expect(importButton).toBeDisabled()

        const file = makeFile()
        fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [file] } })

        expect(screen.getByText(/backup\.json/)).toBeInTheDocument()
        expect(importAllData).not.toHaveBeenCalled()
        expect(onOpenChange).not.toHaveBeenCalled()
        expect(importButton).toBeEnabled()

        fireEvent.click(importButton)

        await waitFor(() => expect(importAllData).toHaveBeenCalledWith('{"state":{}}', null, { allowPlaintext: false }))
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it('passes the password and the plaintext confirmation only on Import', async () => {
        const file = makeFile('plain.json', '{"state":1}')
        render(<ImportDataDialog open onOpenChange={() => {}} />)

        fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [file] } })
        fireEvent.change(screen.getByLabelText('Backup password (if encrypted)'), { target: { value: 'secret' } })
        fireEvent.click(screen.getByRole('checkbox'))

        expect(importAllData).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))

        await waitFor(() => expect(importAllData).toHaveBeenCalledWith('{"state":1}', 'secret', { allowPlaintext: true }))
    })

    it('shows an error and keeps the dialog open when import fails', async () => {
        importAllData.mockRejectedValueOnce(new Error('Unlock your vault before importing a backup.'))
        const onOpenChange = vi.fn()
        render(<ImportDataDialog open onOpenChange={onOpenChange} />)

        fireEvent.change(screen.getByLabelText('Backup file'), { target: { files: [makeFile()] } })
        fireEvent.click(screen.getByRole('button', { name: 'Import' }))

        expect(await screen.findByRole('alert')).toHaveTextContent('Unlock your vault before importing a backup.')
        expect(onOpenChange).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled()
    })
})
