"""Advanced demand forecasting (SARIMA with weekly season) called by the Node backend.

stdin : {"y": [daily units...], "horizon": 30}
stdout: {"method", "values", "lower", "upper", "sd", "wape"} or {"error", "code"}
"""
import json
import sys
import warnings


def main():
    data = json.load(sys.stdin)
    try:
        import numpy as np
        from statsmodels.tsa.statespace.sarimax import SARIMAX
    except ImportError:
        return {"error": "The Python packages are missing. Run: pip install -r python/requirements.txt", "code": "missing"}
    warnings.filterwarnings("ignore")
    y = np.asarray(data["y"], dtype=float)
    h = int(data["horizon"])
    if len(y) < 42:
        return {"error": "The Python model needs at least 42 days of history.", "code": "short"}

    def fit(series):
        return SARIMAX(series, order=(1, 0, 1), seasonal_order=(0, 1, 1, 7), trend=None,
                       enforce_stationarity=False, enforce_invertibility=False).fit(disp=False, maxiter=60)

    # Hold out the last two weeks to measure the real forecast error.
    test = min(14, h)
    held = np.clip(fit(y[:-test]).forecast(test), 0, None)
    actual = y[-test:]
    wape = float(np.abs(actual - held).sum() / actual.sum() * 100) if actual.sum() else None

    result = fit(y).get_forecast(h)
    interval = np.asarray(result.conf_int(alpha=0.2))
    return {
        "method": "python_sarima",
        "values": np.clip(result.predicted_mean, 0, None).tolist(),
        "lower": interval[:, 0].tolist(),
        "upper": interval[:, 1].tolist(),
        "sd": float(np.std(actual - held)),
        "wape": round(wape, 1) if wape is not None else None,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(main()))
    except Exception as exc:  # reported to the UI by the Node side
        print(json.dumps({"error": f"The Python model failed: {exc}", "code": "failed"}))
