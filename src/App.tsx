import { startTransition, useEffect, useRef, useState } from 'react'
import './App.css'
import { BeepPlayer } from './audio'
import {
  ALERT_COOLDOWN_MS,
  DEFAULT_ALERT_DELAY_SECONDS,
  EMPTY_POSTURE_FEEDBACK,
  POSTURE_CONFIG,
  buildCalibrationBaseline,
  evaluatePosture,
  getSmoothedBadState,
  pushRollingResult,
  type CalibrationBaseline,
  type PostureFeedback,
} from './posture'
import {
  clearPoseCanvas,
  createPoseLandmarker,
  detectPoseSample,
  drawPoseOverlay,
  syncCanvasToVideo,
} from './pose'

type CameraState = 'idle' | 'starting' | 'running' | 'error'

function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameRequestRef = useRef<number | null>(null)
  const lastVideoTimeRef = useRef(-1)
  const rollingHistoryRef = useRef<boolean[]>([])
  const badPostureSinceRef = useRef<number | null>(null)
  const lastAlertAtRef = useRef<number>(-Infinity)
  const posePromiseRef = useRef<ReturnType<typeof createPoseLandmarker> | null>(
    null,
  )
  const poseLandmarkerRef = useRef<Awaited<
    ReturnType<typeof createPoseLandmarker>
  > | null>(null)
  const beepPlayerRef = useRef(new BeepPlayer())
  const latestFeedbackRef = useRef<PostureFeedback>(EMPTY_POSTURE_FEEDBACK)
  const soundEnabledRef = useRef(true)
  const calibrationRef = useRef<CalibrationBaseline | null>(null)
  const alertDelayMsRef = useRef(DEFAULT_ALERT_DELAY_SECONDS * 1000)

  const [cameraState, setCameraState] = useState<CameraState>('idle')
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [isModelReady, setIsModelReady] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [alertDelaySeconds, setAlertDelaySeconds] = useState(
    DEFAULT_ALERT_DELAY_SECONDS,
  )
  const [calibration, setCalibration] = useState<CalibrationBaseline | null>(
    null,
  )
  const [feedback, setFeedback] = useState<PostureFeedback>(
    EMPTY_POSTURE_FEEDBACK,
  )

  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  useEffect(() => {
    calibrationRef.current = calibration
  }, [calibration])

  useEffect(() => {
    alertDelayMsRef.current = alertDelaySeconds * 1000
  }, [alertDelaySeconds])

  useEffect(() => {
    const beepPlayer = beepPlayerRef.current

    return () => {
      stopCameraStream()
      poseLandmarkerRef.current?.close()
      beepPlayer.dispose()
    }
  }, [])

  function stopCameraStream() {
    if (frameRequestRef.current !== null) {
      cancelAnimationFrame(frameRequestRef.current)
      frameRequestRef.current = null
    }

    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    lastVideoTimeRef.current = -1
    rollingHistoryRef.current = []
    badPostureSinceRef.current = null

    if (videoRef.current) {
      videoRef.current.pause()
      videoRef.current.srcObject = null
    }

    const canvas = canvasRef.current
    if (canvas) {
      const context = canvas.getContext('2d')
      if (context) {
        clearPoseCanvas(context, canvas)
      }
    }
  }

  async function ensurePoseLandmarker() {
    if (poseLandmarkerRef.current) {
      return poseLandmarkerRef.current
    }

    if (!posePromiseRef.current) {
      posePromiseRef.current = createPoseLandmarker()
    }

    const poseLandmarker = await posePromiseRef.current
    poseLandmarkerRef.current = poseLandmarker
    setIsModelReady(true)

    return poseLandmarker
  }

  function scheduleFrameLoop() {
    const loop = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      const poseLandmarker = poseLandmarkerRef.current

      if (!video || !canvas || !poseLandmarker) {
        return
      }

      frameRequestRef.current = requestAnimationFrame(loop)

      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        return
      }

      syncCanvasToVideo(video, canvas)

      if (video.currentTime === lastVideoTimeRef.current) {
        return
      }

      lastVideoTimeRef.current = video.currentTime

      const context = canvas.getContext('2d')
      if (!context) {
        return
      }

      const poseSample = detectPoseSample(
        poseLandmarker,
        video,
        performance.now(),
      )

      clearPoseCanvas(context, canvas)

      if (poseSample) {
        drawPoseOverlay(context, canvas, poseSample.imageLandmarks)
      }

      const rawFeedback = evaluatePosture(
        poseSample?.imageLandmarks ?? null,
        poseSample?.worldLandmarks ?? null,
        calibrationRef.current,
      )

      latestFeedbackRef.current = rawFeedback

      let nextFeedback = rawFeedback
      const now = performance.now()

      if (rawFeedback.status === 'good' || rawFeedback.status === 'bad') {
        rollingHistoryRef.current = pushRollingResult(
          rollingHistoryRef.current,
          rawFeedback.status === 'bad',
        )

        const smoothedBad = getSmoothedBadState(rollingHistoryRef.current)
        nextFeedback = {
          ...rawFeedback,
          status: smoothedBad ? 'bad' : 'good',
          reasons: smoothedBad
            ? rawFeedback.reasons
            : ['Posture looks stable right now.'],
        }

        if (smoothedBad) {
          if (badPostureSinceRef.current === null) {
            badPostureSinceRef.current = now
          }

          const alertWindowElapsed =
            now - badPostureSinceRef.current >= alertDelayMsRef.current
          const cooldownElapsed = now - lastAlertAtRef.current >= ALERT_COOLDOWN_MS

          if (alertWindowElapsed && cooldownElapsed && soundEnabledRef.current) {
            lastAlertAtRef.current = now
            void beepPlayerRef.current.playBeep()
          }
        } else {
          badPostureSinceRef.current = null
        }
      } else {
        rollingHistoryRef.current = []
        badPostureSinceRef.current = null
      }

      startTransition(() => {
        setFeedback(nextFeedback)
      })
    }

    frameRequestRef.current = requestAnimationFrame(loop)
  }

  async function handleStartCamera() {
    if (cameraState === 'starting' || cameraState === 'running') {
      return
    }

    setCameraError(null)
    setCameraState('starting')

    try {
      await beepPlayerRef.current.prime()
      await ensurePoseLandmarker()

      stopCameraStream()

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })

      const video = videoRef.current

      if (!video) {
        throw new Error('Video element is not available.')
      }

      streamRef.current = stream
      video.srcObject = stream

      await video.play()

      rollingHistoryRef.current = []
      badPostureSinceRef.current = null
      setFeedback(EMPTY_POSTURE_FEEDBACK)
      setCameraState('running')

      scheduleFrameLoop()
    } catch (error) {
      stopCameraStream()
      setCameraState('error')
      setCameraError(
        error instanceof Error
          ? error.message
          : 'Could not start the webcam.',
      )
    }
  }

  function handleStopCamera() {
    stopCameraStream()
    setFeedback(EMPTY_POSTURE_FEEDBACK)
    setCameraState('idle')
  }

  function handleToggleSound() {
    const nextEnabled = !soundEnabledRef.current
    soundEnabledRef.current = nextEnabled
    setSoundEnabled(nextEnabled)

    if (nextEnabled) {
      void beepPlayerRef.current.prime()
    }
  }

  function handleCalibrate() {
    if (!latestFeedbackRef.current.metrics) {
      return
    }

    const nextCalibration = buildCalibrationBaseline(
      latestFeedbackRef.current.metrics,
    )

    setCalibration(nextCalibration)
  }

  const statusLabel =
    feedback.status === 'good'
      ? 'Good posture'
      : feedback.status === 'bad'
        ? 'Bad posture'
        : 'No person detected'

  const scoreLabel =
    feedback.score === null ? '--' : `${Math.round(feedback.score)} / 100`

  const canCalibrate =
    cameraState === 'running' &&
    (feedback.status === 'good' || feedback.status === 'bad') &&
    feedback.metrics !== null

  return (
    <main className="app-shell">
      <section className="hero-panel">
        <div className="hero-copy">
          <p className="eyebrow">PostureGuard</p>
          <h1>Local webcam posture coach for desk work.</h1>
          <p className="hero-text">
            PostureGuard runs fully in your browser, estimates your pose on the
            device, and plays a short beep only after bad posture persists.
          </p>
        </div>

        <div className="hero-stats">
          <article className="stat-card">
            <span className="stat-label">Status</span>
            <span className={`status-badge status-${feedback.status}`}>
              {statusLabel}
            </span>
          </article>
          <article className="stat-card">
            <span className="stat-label">Posture score</span>
            <strong className="stat-value">{scoreLabel}</strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">Calibration</span>
            <strong className="stat-value">
              {calibration ? 'Saved baseline' : 'Not calibrated'}
            </strong>
          </article>
          <article className="stat-card">
            <span className="stat-label">Model</span>
            <strong className="stat-value">
              {isModelReady ? 'Ready' : 'Loads on first start'}
            </strong>
          </article>
        </div>
      </section>

      <section className="workspace-grid">
        <div className="video-panel panel">
          <div className="panel-header">
            <div>
              <p className="panel-eyebrow">Live camera</p>
              <h2>Webcam and pose overlay</h2>
            </div>
            <span className="privacy-chip">Frames stay on this device</span>
          </div>

          <div className="video-stage">
            <video
              ref={videoRef}
              className="camera-layer"
              playsInline
              muted
              aria-label="Webcam feed"
            />
            <canvas
              ref={canvasRef}
              className="overlay-layer"
              aria-label="Pose overlay"
            />

            {cameraState !== 'running' && (
              <div className="video-placeholder">
                <p>
                  {cameraState === 'starting'
                    ? 'Requesting camera access and loading pose model...'
                    : 'Press Start camera to begin posture tracking.'}
                </p>
              </div>
            )}
          </div>

          <div className="camera-actions">
            <button
              type="button"
              className="primary-button"
              onClick={handleStartCamera}
              disabled={cameraState === 'starting' || cameraState === 'running'}
            >
              Start camera
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handleStopCamera}
              disabled={cameraState !== 'running'}
            >
              Stop camera
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handleCalibrate}
              disabled={!canCalibrate}
            >
              Calibrate good posture
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handleToggleSound}
            >
              {soundEnabled ? 'Sound on' : 'Sound off'}
            </button>
          </div>

          {cameraError && <p className="error-text">{cameraError}</p>}
        </div>

        <div className="sidebar">
          <section className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-eyebrow">Monitor</p>
                <h2>Detection summary</h2>
              </div>
            </div>

            <div className="summary-grid">
              <article className="mini-card">
                <span className="mini-label">Alert after</span>
                <strong>{alertDelaySeconds.toFixed(1)}s</strong>
              </article>
              <article className="mini-card">
                <span className="mini-label">Cooldown</span>
                <strong>{ALERT_COOLDOWN_MS / 1000}s</strong>
              </article>
              <article className="mini-card">
                <span className="mini-label">Smoothing window</span>
                <strong>{POSTURE_CONFIG.rollingWindowSize} frames</strong>
              </article>
            </div>

            <label className="slider-control">
              <span>Bad posture alert delay</span>
              <input
                type="range"
                min="1"
                max="8"
                step="0.5"
                value={alertDelaySeconds}
                onChange={(event) =>
                  setAlertDelaySeconds(Number(event.target.value))
                }
              />
            </label>

            <div className="reason-panel">
              <h3>Current readout</h3>
              <ul>
                {feedback.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <p className="panel-eyebrow">Calibration</p>
                <h2>How baseline mode works</h2>
              </div>
            </div>

            <p className="panel-text">
              Sit upright, look at the screen naturally, then press{' '}
              <strong>Calibrate good posture</strong>. Future frames are compared
              against your captured baseline with relaxed margins, instead of
              using only the default thresholds.
            </p>

            <p className="panel-text">
              Calibration status:{' '}
              <strong>{calibration ? 'Baseline saved' : 'No baseline yet'}</strong>
            </p>
          </section>

          <section className="panel note-panel">
            <div className="panel-header">
              <div>
                <p className="panel-eyebrow">Important</p>
                <h2>Not medical advice</h2>
              </div>
            </div>

            <p className="panel-text">
              This MVP uses simple webcam heuristics and can miss nuanced posture
              issues. It is a lightweight desk reminder, not a diagnosis or
              medical recommendation.
            </p>
          </section>
        </div>
      </section>
    </main>
  )
}

export default App
