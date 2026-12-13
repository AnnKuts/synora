import { useState } from 'react';
import { VAULT_IMAGE_ROUTE, vaultImagePath } from '../vault-image.js';

export function VaultImage({
  noteId,
  destination,
  alt,
}: {
  noteId: string;
  destination: string;
  alt: string;
}) {
  const [failed, setFailed] = useState(false);
  const path = vaultImagePath(noteId, destination);
  if (path === null || failed) {
    return (
      <span className="md-image-missing" title={destination}>
        {alt === '' ? destination : alt}
      </span>
    );
  }
  return (
    <img
      className="md-image"
      src={VAULT_IMAGE_ROUTE + path.split('/').map(encodeURIComponent).join('/')}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}
