import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeServer, ebookFile, downloadName, ebookPosition,
    positionPayload, samePosition } from '../src/audiobookshelf-core.js'

test('server paths survive normalization; credentials and non-HTTP URLs are refused', () => {
    assert.equal(normalizeServer(' https://example.org/abs/ '), 'https://example.org/abs')
    for (const value of ['file:///tmp/books', 'https://u:p@example.org',
        'https://example.org?token=secret', 'https://example.org/#x', 'not a URL'])
        assert.throws(() => normalizeServer(value))
})

test('primary ebooks are detected without treating audio or supplementary files as ebooks', () => {
    assert.equal(ebookFile({ media: { audioFiles: [{}] } }), undefined)
    assert.equal(ebookFile({ media: { ebookFormat: 'epub' } }).ebookFormat, 'epub')
    const file = { isEBookFile: true, metadata: { filename: '../book.epub' } }
    assert.equal(ebookFile({ libraryFiles: [file] }), file)
    assert.equal(ebookFile({ libraryFiles: [{ ...file, isSupplementary: true }] }), undefined)
    assert.equal(downloadName({ id: '../id', media: { ebookFile: file } }),
        '..%2Fid-.._book.epub')
})

test('ebook sync uses CFI and fraction without changing audiobook progress', () => {
    const position = ebookPosition({ ebookLocation: 'epubcfi(/6/2)', ebookProgress: 0.25,
        currentTime: 123, progress: 0.8, lastUpdate: 1000 })
    assert.deepEqual(positionPayload(position), {
        ebookLocation: 'epubcfi(/6/2)', ebookProgress: 0.25,
    })
    assert.equal(ebookPosition({ currentTime: 123 }), null)
    assert.equal(ebookPosition({ ebookProgress: 3 }).fraction, 1)
    assert.ok(samePosition(position, { ...position, updated: 2000 }))
    assert.ok(!samePosition(position, { ...position, cfi: 'epubcfi(/6/4)' }))
})
