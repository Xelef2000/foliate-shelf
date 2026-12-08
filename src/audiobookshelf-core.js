// Pure API/data helpers, also used by the protocol tests.
export const normalizeServer = value => {
    const url = value.trim().replace(/\/+$/, '')
    if (!/^https?:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/.test(url))
        throw new Error('Enter an HTTP or HTTPS server URL without credentials, query, or fragment')
    return url
}

export const ebookFile = item => item.media?.ebookFile
    ?? item.libraryFiles?.find(file => file.isEBookFile && !file.isSupplementary)
    ?? (item.media?.ebookFormat ? { ebookFormat: item.media.ebookFormat } : undefined)

export const downloadName = item => {
    const file = ebookFile(item)
    const name = file?.metadata?.filename ?? `book.${file?.ebookFormat ?? 'epub'}`
    // eslint-disable-next-line no-control-regex
    return `${encodeURIComponent(item.id)}-${name.replace(/[/\\\x00-\x1f]/g, '_')}`
}

export const ebookPosition = progress => {
    if (!progress || (!progress.ebookLocation && !Number.isFinite(progress.ebookProgress))) return null
    return {
        cfi: progress.ebookLocation || null,
        fraction: Math.max(0, Math.min(1, progress.ebookProgress ?? 0)),
        updated: progress.lastUpdate ?? 0,
    }
}

export const positionPayload = position => ({
    ebookLocation: position.cfi,
    ebookProgress: position.fraction,
    // Do not change the audiobook's progress or finished state.
})

export const samePosition = (a, b) => a?.cfi === b?.cfi
    && Math.abs((a?.fraction ?? 0) - (b?.fraction ?? 0)) < 0.000001
