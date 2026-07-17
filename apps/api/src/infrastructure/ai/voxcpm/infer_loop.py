"""VoxCPM2 ONNX autoregressive decode loop."""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    import onnxruntime as ort


def run_inference(
    prefill_sess: ort.InferenceSession,
    decode_sess: ort.InferenceSession,
    text_token: np.ndarray,
    text_mask: np.ndarray,
    audio_feat: np.ndarray,
    audio_mask: np.ndarray,
    *,
    min_len: int = 5,
    max_len: int = 300,
    cfg_value: float = 2.0,
    device_type: str = "cpu",
    device_id: int = 0,
) -> np.ndarray:
    """Run prefill + autoregressive decode; returns latents for VAE decode."""
    import onnxruntime as ort

    prefill_in_names = [inp.name for inp in prefill_sess.get_inputs()]
    prefill_out_names = [out.name for out in prefill_sess.get_outputs()]
    decode_in_names = [inp.name for inp in decode_sess.get_inputs()]
    decode_out_names = [out.name for out in decode_sess.get_outputs()]

    text_ort = ort.OrtValue.ortvalue_from_numpy(text_token, device_type, device_id)
    text_mask_ort = ort.OrtValue.ortvalue_from_numpy(text_mask, device_type, device_id)
    feat_ort = ort.OrtValue.ortvalue_from_numpy(audio_feat.astype(np.float32), device_type, device_id)
    feat_mask_ort = ort.OrtValue.ortvalue_from_numpy(audio_mask, device_type, device_id)

    prefill_feed = {
        prefill_in_names[0]: text_ort,
        prefill_in_names[1]: text_mask_ort,
        prefill_in_names[2]: feat_ort,
        prefill_in_names[3]: feat_mask_ort,
    }
    prefill_out = prefill_sess.run_with_ort_values(prefill_out_names, prefill_feed)

    (
        dit_hidden_ort,
        base_keys_ort,
        base_values_ort,
        residual_keys_ort,
        residual_values_ort,
        prefix_feat_cond_ort,
    ) = prefill_out

    pred_seq: list[np.ndarray] = []
    cfg_ort = ort.OrtValue.ortvalue_from_numpy(
        np.array(cfg_value, dtype=np.float32), device_type, device_id
    )

    for _step in range(max_len):
        noise = np.random.randn(*prefix_feat_cond_ort.shape()).astype(np.float32)
        noise_ort = ort.OrtValue.ortvalue_from_numpy(noise, device_type, device_id)

        decode_feed = {
            decode_in_names[0]: dit_hidden_ort,
            decode_in_names[1]: base_keys_ort,
            decode_in_names[2]: base_values_ort,
            decode_in_names[3]: residual_keys_ort,
            decode_in_names[4]: residual_values_ort,
            decode_in_names[5]: prefix_feat_cond_ort,
            decode_in_names[6]: noise_ort,
            decode_in_names[7]: cfg_ort,
        }

        dec_out = decode_sess.run_with_ort_values(decode_out_names, decode_feed)
        (
            pred_feat_ort,
            new_dit_hidden_ort,
            new_base_keys_ort,
            new_base_values_ort,
            new_residual_keys_ort,
            new_residual_values_ort,
            stop_flag_ort,
        ) = dec_out

        pred_seq.append(pred_feat_ort.numpy())
        prefix_feat_cond_ort = pred_feat_ort
        dit_hidden_ort = new_dit_hidden_ort
        base_keys_ort = new_base_keys_ort
        base_values_ort = new_base_values_ort
        residual_keys_ort = new_residual_keys_ort
        residual_values_ort = new_residual_values_ort

        flag = bool(stop_flag_ort.numpy().reshape(-1)[0])
        if len(pred_seq) > min_len and flag:
            break

    if not pred_seq:
        return np.zeros((1, 64, 0), dtype=np.float32)

    seq = np.stack(pred_seq, axis=1)
    seq = np.transpose(seq, (0, 3, 1, 2))
    batch, dim, steps, patches = seq.shape
    return seq.reshape(batch, dim, steps * patches).astype(np.float32)
