const STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'CT', 'DD', 'DL', 'DN', 'GA',
  'GJ', 'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN',
  'MP', 'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TN', 'TR', 'TS',
  'UA', 'UK', 'UP', 'WB',
])

const DIGIT_FROM_LETTER = { O: '0', I: '1', B: '8', S: '5' }
const LETTER_FROM_DIGIT = { 0: 'O', 1: 'I', 8: 'B', 5: 'S' }

function convertCharacters(value, role) {
  const substitutions = { letters: LETTER_FROM_DIGIT, digits: DIGIT_FROM_LETTER }[role]
  let corrections = 0
  let converted = ''

  for (const character of value) {
    if (role === 'letters' && /^[A-Z]$/.test(character)) {
      converted += character
    } else if (role === 'digits' && /^[0-9]$/.test(character)) {
      converted += character
    } else if (substitutions[character]) {
      converted += substitutions[character]
      corrections += 1
    } else {
      return null
    }
  }

  return { value: converted, corrections }
}

export function validateIndianRegistration(input) {
  if (typeof input !== 'string') return null
  const value = input.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const candidates = new Map()

  function addCandidate(segments, expectedRoles) {
    const converted = segments.map((segment, index) => convertCharacters(segment, expectedRoles[index]))
    if (converted.some((segment) => !segment)) return

    const registration = converted.map((segment) => segment.value).join('')
    const corrections = converted.reduce((total, segment) => total + segment.corrections, 0)
    const existing = candidates.get(registration)
    if (existing === undefined || corrections < existing) candidates.set(registration, corrections)
  }

  if (value.length === 10) {
    const year = convertCharacters(value.slice(0, 2), 'digits')
    const seriesCode = convertCharacters(value.slice(2, 4), 'letters')
    const serial = convertCharacters(value.slice(4, 8), 'digits')
    const suffix = convertCharacters(value.slice(8), 'letters')
    if (year && seriesCode?.value === 'BH' && serial && suffix) {
      const registration = `${year.value}${seriesCode.value}${serial.value}${suffix.value}`
      const corrections = year.corrections + seriesCode.corrections + serial.corrections + suffix.corrections
      candidates.set(registration, corrections)
    }
  }

  const stateCode = convertCharacters(value.slice(0, 2), 'letters')?.value
  const districtLengths = stateCode === 'DL' ? [1, 2] : [2]
  for (const districtLength of districtLengths) {
    for (const seriesLength of [1, 2, 3]) {
      if (value.length !== 2 + districtLength + seriesLength + 4) continue
      addCandidate([
        value.slice(0, 2),
        value.slice(2, 2 + districtLength),
        value.slice(2 + districtLength, 2 + districtLength + seriesLength),
        value.slice(-4),
      ], ['letters', 'digits', 'letters', 'digits'])
    }
  }

  const valid = [...candidates.entries()]
    .filter(([registration]) => {
      if (/^\d{2}BH\d{4}[A-Z]{2}$/.test(registration)) return true
      const match = registration.match(/^([A-Z]{2})(\d{1,2})[A-Z]{1,3}\d{4}$/)
      if (!match || !STATE_CODES.has(match[1])) return false
      if (match[2].length === 1 && match[1] !== 'DL') return false
      const districtCode = Number(match[2])
      return districtCode >= 1 && districtCode <= 99
    })
    .sort((first, second) => first[1] - second[1])

  if (valid.length === 0 || (valid[1] && valid[1][1] === valid[0][1] && valid[1][0] !== valid[0][0])) {
    return null
  }

  return { registration: valid[0][0], corrections: valid[0][1] }
}

export function extractPlateResult(data) {
  const lines = (data.blocks ?? [])
    .flatMap((block) => (block.paragraphs ?? []).flatMap((paragraph) => paragraph.lines ?? []))
    .map((line) => ({
      text: line.text.toUpperCase().replace(/[^A-Z0-9]/g, ''),
      confidence: line.confidence,
      box: line.bbox,
      width: line.bbox.x1 - line.bbox.x0,
    }))
    .filter((line) => line.text.length >= 3)

  const widestLine = Math.max(0, ...lines.map((line) => line.width))
  const plateLines = lines
    .filter((line) => widestLine > 0 && line.width >= widestLine * 0.52)
    .sort((first, second) => first.box.y0 - second.box.y0)

  if (plateLines.length > 0) {
    const confidence = plateLines.reduce((total, line) => total + line.confidence, 0) / plateLines.length
    return {
      text: plateLines.map((line) => line.text).join(''),
      confidence,
      bounds: {
        left: Math.min(...plateLines.map((line) => line.box.x0)),
        top: Math.min(...plateLines.map((line) => line.box.y0)),
        right: Math.max(...plateLines.map((line) => line.box.x1)),
        bottom: Math.max(...plateLines.map((line) => line.box.y1)),
      },
    }
  }

  return {
    text: data.text.toUpperCase().replace(/[^A-Z0-9]/g, ''),
    confidence: data.confidence,
    bounds: null,
  }
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The captured image could not be opened.'))
    image.src = url
  })
}

export function imageToCanvas(image, maxDimension = 2000) {
  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing is unavailable in this browser.')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

export function cropCandidate(canvas, bounds) {
  if (!bounds) return null
  const paddingX = Math.max(8, (bounds.right - bounds.left) * 0.1)
  const paddingY = Math.max(8, (bounds.bottom - bounds.top) * 0.12)
  const left = Math.max(0, Math.floor(bounds.left - paddingX))
  const top = Math.max(0, Math.floor(bounds.top - paddingY))
  const right = Math.min(canvas.width, Math.ceil(bounds.right + paddingX))
  const bottom = Math.min(canvas.height, Math.ceil(bounds.bottom + paddingY))
  if (right <= left || bottom <= top) return null

  const crop = document.createElement('canvas')
  crop.width = right - left
  crop.height = bottom - top
  const context = crop.getContext('2d')
  if (!context) throw new Error('Image cropping is unavailable in this browser.')
  context.drawImage(canvas, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height)
  return crop
}

export function preprocessPlateImage(source) {
  const scale = Math.min(3, 1500 / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Image enhancement is unavailable in this browser.')

  context.filter = 'grayscale(1) contrast(1.35) brightness(1.05) blur(0.35px)'
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  context.filter = 'none'

  const { width, height } = canvas
  const imageData = context.getImageData(0, 0, width, height)
  const gray = new Uint8Array(width * height)
  const histogram = new Uint32Array(256)
  for (let index = 0; index < gray.length; index += 1) {
    const value = imageData.data[index * 4]
    gray[index] = value
    histogram[value] += 1
  }

  const pixelCount = gray.length
  const lowTarget = pixelCount * 0.02
  const highTarget = pixelCount * 0.98
  let low = 0
  let high = 255
  let count = 0
  for (let value = 0; value < 256; value += 1) {
    count += histogram[value]
    if (count < lowTarget) low = value
    if (count < highTarget) high = value
  }
  const range = Math.max(1, high - low)
  for (let index = 0; index < gray.length; index += 1) {
    gray[index] = Math.max(0, Math.min(255, ((gray[index] - low) * 255) / range))
  }

  const integralWidth = width + 1
  const integral = new Uint32Array(integralWidth * (height + 1))
  for (let y = 0; y < height; y += 1) {
    let rowTotal = 0
    for (let x = 0; x < width; x += 1) {
      rowTotal += gray[y * width + x]
      integral[(y + 1) * integralWidth + x + 1] = integral[y * integralWidth + x + 1] + rowTotal
    }
  }

  const thresholdData = context.createImageData(width, height)
  const radius = Math.max(5, Math.min(24, Math.round(Math.min(width, height) * 0.045)))
  for (let y = 0; y < height; y += 1) {
    const top = Math.max(0, y - radius)
    const bottom = Math.min(height - 1, y + radius)
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - radius)
      const right = Math.min(width - 1, x + radius)
      const area = (right - left + 1) * (bottom - top + 1)
      const sum = integral[(bottom + 1) * integralWidth + right + 1]
        - integral[top * integralWidth + right + 1]
        - integral[(bottom + 1) * integralWidth + left]
        + integral[top * integralWidth + left]
      const localMean = sum / area
      const index = y * width + x
      const sharpened = Math.max(0, Math.min(255, gray[index] + (gray[index] - localMean) * 0.35))
      const offset = index * 4
      const color = sharpened < localMean - 8 ? 0 : 255
      thresholdData.data[offset] = color
      thresholdData.data[offset + 1] = color
      thresholdData.data[offset + 2] = color
      thresholdData.data[offset + 3] = 255
    }
  }

  const thresholdCanvas = document.createElement('canvas')
  thresholdCanvas.width = width
  thresholdCanvas.height = height
  const thresholdContext = thresholdCanvas.getContext('2d')
  if (!thresholdContext) throw new Error('Thresholding is unavailable in this browser.')
  thresholdContext.putImageData(thresholdData, 0, 0)
  return thresholdCanvas
}

export function rotateCanvas(source, degrees) {
  const rotated = document.createElement('canvas')
  const swapDimensions = degrees === 90 || degrees === 270
  rotated.width = swapDimensions ? source.height : source.width
  rotated.height = swapDimensions ? source.width : source.height
  const context = rotated.getContext('2d')
  if (!context) throw new Error('Image rotation is unavailable in this browser.')
  context.translate(rotated.width / 2, rotated.height / 2)
  context.rotate((degrees * Math.PI) / 180)
  context.drawImage(source, -source.width / 2, -source.height / 2)
  return rotated
}

export function createPlatePreview(canvas, bounds) {
  const crop = cropCandidate(canvas, bounds)
  if (!crop) return null
  return new Promise((resolve) => {
    crop.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/jpeg', 0.9)
  })
}

function chooseCandidate(candidates) {
  const grouped = new Map()
  for (const candidate of candidates) {
    const current = grouped.get(candidate.registration) ?? {
      registration: candidate.registration,
      corrections: candidate.corrections,
      count: 0,
      confidenceTotal: 0,
      confidenceCount: 0,
    }
    current.count += 1
    current.corrections = Math.min(current.corrections, candidate.corrections)
    if (candidate.confidence > 0) {
      current.confidenceTotal += candidate.confidence
      current.confidenceCount += 1
    }
    grouped.set(candidate.registration, current)
  }

  const ranked = [...grouped.values()].map((candidate) => ({
    ...candidate,
    confidence: candidate.confidenceCount
      ? candidate.confidenceTotal / candidate.confidenceCount
      : 0,
  })).sort((first, second) => (
    second.count - first.count
    || first.corrections - second.corrections
    || second.confidence - first.confidence
  ))

  if (!ranked.length) return null
  const [best, next] = ranked
  if (next
    && next.count === best.count
    && next.corrections === best.corrections
    && Math.abs(next.confidence - best.confidence) < 15) {
    return null
  }
  return best
}

export async function recognizeIndianPlate(worker, imageUrl, onProgress) {
  const image = await loadImage(imageUrl)
  const source = imageToCanvas(image)
  const candidates = []
  const rawResults = []
  let detectedBounds = null

  async function runPass(canvas, pageSegmentationMode, sourceImage = false) {
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
      tessedit_pageseg_mode: pageSegmentationMode,
      user_defined_dpi: '300',
    })
    const { data } = await worker.recognize(canvas, {}, { blocks: true })
    const result = extractPlateResult(data)
    if (result.text) rawResults.push(result)
    if (sourceImage && result.bounds && (!detectedBounds || result.confidence > detectedBounds.confidence)) {
      detectedBounds = { ...result.bounds, confidence: result.confidence }
    }

    const valid = validateIndianRegistration(result.text)
    if (valid) candidates.push({ ...valid, confidence: result.confidence })
    return result
  }

  onProgress('Finding the plate region…')
  const sparseResult = await runPass(source, '11', true)
  if (!sparseResult.bounds || !validateIndianRegistration(sparseResult.text)) {
    await runPass(source, '8', true)
  }

  let bounds = detectedBounds
    ? { left: detectedBounds.left, top: detectedBounds.top, right: detectedBounds.right, bottom: detectedBounds.bottom }
    : null
  let previewCanvas = source
  const sourceCrop = cropCandidate(source, bounds) ?? source

  if (bounds) {
    onProgress('Enhancing the plate image…')
    const enhancedCrop = preprocessPlateImage(sourceCrop)
    onProgress('Reading plate characters…')
    await runPass(sourceCrop, '6')
    await runPass(sourceCrop, '8')
    await runPass(enhancedCrop, '6')
    await runPass(enhancedCrop, '8')
  }

  if (!candidates.length) {
    const bestRaw = [...rawResults].sort((first, second) => (
      Math.abs(first.text.length - 10) - Math.abs(second.text.length - 10)
      || second.confidence - first.confidence
    ))[0]

    if (!bestRaw || bestRaw.text.length < 8) {
      for (const degrees of [90, 180, 270]) {
        onProgress('Checking another image orientation…')
        const rotated = rotateCanvas(source, degrees)
        const rotatedResult = await runPass(rotated, '11', true)
        if (rotatedResult.bounds) {
          bounds = rotatedResult.bounds
          previewCanvas = rotated
        }
        if (validateIndianRegistration(rotatedResult.text)) break
        if (!rotatedResult.bounds) {
          const fallback = await runPass(rotated, '8', true)
          if (fallback.bounds) {
            bounds = fallback.bounds
            previewCanvas = rotated
          }
        }
        if (candidates.length) break
      }
    }
  }

  const selected = chooseCandidate(candidates)
  const bestRaw = [...rawResults].sort((first, second) => (
    Math.abs(first.text.length - 10) - Math.abs(second.text.length - 10)
    || second.confidence - first.confidence
  ))[0]

  return {
    registration: selected?.registration ?? '',
    confidence: selected?.confidence ?? null,
    corrections: selected?.corrections ?? 0,
    rawText: bestRaw?.text ?? '',
    platePreviewUrl: await createPlatePreview(previewCanvas, bounds),
  }
}
