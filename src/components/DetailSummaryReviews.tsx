import { useEffect, useState } from "react";
import type { GameDetailsPayload } from "../types";
import { fetchGameDetails, saveUserReview } from "../lib/tauri";
import { CheckIcon, ThumbDownIcon, ThumbUpIcon } from "./icons";

interface DetailSummaryReviewsProps {
  gameId: string;
}

export default function DetailSummaryReviews({ gameId }: DetailSummaryReviewsProps) {
  const [details, setDetails] = useState<GameDetailsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewText, setReviewText] = useState("");
  const [recommended, setRecommended] = useState(true);
  const [savingReview, setSavingReview] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setSavedNotice(false);
    fetchGameDetails(gameId)
      .then((res) => {
        if (!cancelled) {
          setDetails(res);
          setReviewText(res.user_review ?? "");
          setRecommended(res.user_recommended ?? true);
        }
      })
      .catch(() => {
        if (!cancelled) setDetails(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const handleSaveReview = async () => {
    setSavingReview(true);
    setSavedNotice(false);
    try {
      const updated = await saveUserReview(gameId, reviewText, recommended);
      setDetails(updated);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
    } catch {
      // ignore
    } finally {
      setSavingReview(false);
    }
  };

  const sourceLabel =
    details?.source === "steam"
      ? "Steam"
      : details?.source === "wikipedia_es"
        ? "Wikipedia ES"
        : details?.source === "wikipedia_en"
          ? "Wikipedia EN"
          : null;

  return (
    <div className="gdm-summary-section">
      <div className="gdm-summary-header">
        <h4>Sinopsis y Reseñas</h4>
        <div className="gdm-summary-badges">
          {details?.rating != null && (
            <span className="gdm-rating-pill">
              <ThumbUpIcon size={12} /> {details.rating}%
              {details.review_summary ? ` • ${details.review_summary}` : ""}
              {details.reviews_count ? ` (${details.reviews_count.toLocaleString()})` : ""}
            </span>
          )}
          {sourceLabel && <span className="gdm-source-pill">{sourceLabel}</span>}
        </div>
      </div>

      {loading ? (
        <p className="gdm-summary-muted">Buscando sinopsis y reseñas...</p>
      ) : details?.summary ? (
        <p className="gdm-summary-text">{details.summary}</p>
      ) : (
        <p className="gdm-summary-muted">
          No se encontró sinopsis automática para este título. Podés escribir tu propia reseña abajo.
        </p>
      )}

      {details && details.screenshots.length > 0 && (
        <div className="gdm-screenshots-row">
          {details.screenshots.map((url, idx) => (
            <button
              key={url}
              type="button"
              className="gdm-screenshot-thumb"
              onClick={() => setLightboxUrl(url)}
              aria-label={`Ver captura ${idx + 1}`}
            >
              <img src={url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}

      <div className="gdm-user-review">
        <div className="gdm-user-review-top">
          <span className="gdm-user-review-label">Tu reseña</span>
          <div className="gdm-rec-toggle">
            <button
              type="button"
              className={`gdm-rec-btn ${recommended ? "active-yes" : ""}`}
              onClick={() => setRecommended(true)}
            >
              <ThumbUpIcon size={13} /> Recomiendo
            </button>
            <button
              type="button"
              className={`gdm-rec-btn ${!recommended ? "active-no" : ""}`}
              onClick={() => setRecommended(false)}
            >
              <ThumbDownIcon size={13} /> No recomiendo
            </button>
          </div>
        </div>
        <div className="gdm-user-review-form">
          <div className="gdm-user-review-input-wrap">
            <textarea
              className="gdm-user-review-input"
              rows={2}
              maxLength={255}
              placeholder="Escribí tus notas o reseña personal sobre este juego..."
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value.slice(0, 255))}
            />
            {reviewText.length >= 205 && (
              <span
                className={`gdm-review-char-count ${
                  reviewText.length >= 255 ? "is-limit" : ""
                }`}
                aria-live="polite"
              >
                {reviewText.length} / 255
              </span>
            )}
          </div>
          <button
            type="button"
            className="gdm-user-review-save"
            onClick={handleSaveReview}
            disabled={savingReview}
          >
            {savingReview ? (
              "Guardando..."
            ) : savedNotice ? (
              <>
                Guardado <CheckIcon size={13} />
              </>
            ) : (
              "Guardar"
            )}
          </button>
        </div>
      </div>

      {lightboxUrl && (
        <div
          className="gdm-lightbox"
          onClick={() => setLightboxUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <img src={lightboxUrl} alt="Captura del juego" />
        </div>
      )}
    </div>
  );
}
