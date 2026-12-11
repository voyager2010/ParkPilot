import { useEffect, useRef, useState } from 'react'
import { createWorker } from 'tesseract.js'
import {
  recognizeIndianPlate,
  validateIndianRegistration,
} from './plateRecognition.js'
import './App.css'

function App() {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const workerRef = useRef(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [registration, setRegistration] = useState('')
  const [status, setStatus] = useState('Open the camera, then scan a number plate.')
  const [scanning, setScanning] = useState(false)

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    workerRef.current?.terminate()
  }, [])

  async function startCamera() {
    setStatus('Starting camera…')
    setRegistration('')

    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('Camera is not supported. Use HTTPS or localhost in a modern browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = stream
      setCameraOn(true)
      setStatus('Camera ready. Hold the number plate clearly in the frame.')
    } catch (error) {
      setStatus(error.name === 'NotAllowedError'
        ? 'Camera permission denied. Allow camera access and try again.'
        : 'Could not start the camera.')
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    setCameraOn(false)
  }

  useEffect(() => {
    if (cameraOn && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => {
        setStatus('Camera preview could not start.')
      })
    }
  }, [cameraOn])

  async function scanPlate() {
    const video = videoRef.current
    if (!video || video.readyState < 2) {
      setStatus('Camera is not ready. Wait one second and scan again.')
      return
    }

    setScanning(true)
    setStatus('Scanning number plate…')

    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d')
      context.drawImage(video, 0, 0, canvas.width, canvas.height)

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
      if (!blob) throw new Error('Could not capture the camera image.')

      const imageUrl = URL.createObjectURL(blob)
      try {
        if (!workerRef.current) workerRef.current = await createWorker('eng')
        const result = await recognizeIndianPlate(workerRef.current, imageUrl, setStatus)
        const validated = validateIndianRegistration(result.registration)
        if (validated) {
          setRegistration(validated.registration)
          setStatus('Number plate detected.')
        } else {
          setRegistration('')
          setStatus('Number plate not detected clearly. Scan again.')
        }
      } finally {
        URL.revokeObjectURL(imageUrl)
      }
    } catch (error) {
      setStatus(error.message || 'Scanning failed. Please try again.')
    } finally {
      setScanning(false)
    }
  }

  return (
    <main className="scanner">
      <h1>Number Plate Scanner</h1>

      <div className="camera">
        {cameraOn ? (
          <video ref={videoRef} autoPlay playsInline muted />
        ) : (
          <div className="camera-empty">Camera is off</div>
        )}
        {cameraOn && <div className="frame" />}
      </div>

      <div className="actions">
        {!cameraOn ? (
          <button type="button" onClick={startCamera}>Open camera</button>
        ) : (
          <>
            <button type="button" onClick={scanPlate} disabled={scanning}>
              {scanning ? 'Scanning…' : 'Scan number plate'}
            </button>
            <button type="button" className="secondary" onClick={stopCamera} disabled={scanning}>
              Close camera
            </button>
          </>
        )}
      </div>

      <label htmlFor="registration">Registration number</label>
      <input
        id="registration"
        value={registration}
        onChange={(event) => setRegistration(event.target.value.toUpperCase())}
        placeholder="Automatically filled after scan"
        autoComplete="off"
      />
      <p className="status" role="status">{status}</p>
    </main>
  )
}

export default App
