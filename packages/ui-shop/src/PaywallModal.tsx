import type { EntitlementStore, ProductId, PurchaseResult } from '@flare-engine/iap';
import { useIAP } from '@flare-engine/iap';
import { Button, Label, Modal } from '@flare-engine/ui';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { LocalizeFn, PaywallStrings } from './types.js';

export interface PaywallModalProps {
  readonly visible: boolean;
  readonly productId: ProductId;
  readonly entitlementStore: EntitlementStore;
  readonly strings: PaywallStrings;
  readonly localize: LocalizeFn;
  readonly onDismiss: () => void;
  readonly onPurchased?: (result: PurchaseResult) => void;
  readonly onError?: (error: Error) => void;
}

/**
 * Parent owns visibility — the paywall never hides itself except on successful
 * purchase. This keeps routing logic in the caller and avoids double-close races.
 *
 * One showing lasts from the moment the modal becomes visible until it is hidden,
 * unmounted or given another `productId`. A purchase error is shown only in the
 * showing it happened in. A purchase that settles after its showing ended still
 * grants the product and calls `onPurchased` or `onError`, but not `onDismiss`.
 *
 * So a modal that is hidden and shown again, or unmounted and mounted again, while a
 * purchase is pending is not closed by that purchase and stays open after it succeeds.
 * Close it from `onPurchased`, or when `entitlementStore.onChange` fires.
 */
export function PaywallModal({
  visible,
  productId,
  entitlementStore,
  strings,
  localize,
  onDismiss,
  onPurchased,
  onError,
}: PaywallModalProps): React.ReactNode {
  const provider = useIAP();
  const [purchasing, setPurchasing] = useState(false);
  const [purchaseError, setPurchaseError] = useState<Error | null>(null);
  // The product on screen, or null while hidden. A change ends one showing.
  const shown = visible ? productId : null;
  const [prevShown, setPrevShown] = useState(shown);
  if (shown !== prevShown) {
    // Reset while rendering, not in an effect, so the next showing never paints the old error.
    setPrevShown(shown);
    setPurchaseError(null);
  }
  // How many showings have ended. A purchase reads it before and after the store call
  // to tell whether the showing it started in is still the one on screen.
  const endedShowings = useRef(0);
  useEffect(() => {
    if (shown === null) return;
    return () => {
      endedShowings.current += 1;
    };
  }, [shown]);

  if (!visible) return null;

  async function handlePurchase(): Promise<void> {
    const startedIn = endedShowings.current;
    setPurchasing(true);
    setPurchaseError(null);
    try {
      const result = await provider.purchase(productId);
      if (result.status === 'purchased') {
        entitlementStore.grantProduct(productId);
        onPurchased?.(result);
        if (endedShowings.current === startedIn) onDismiss();
      } else if (result.status === 'failed') {
        const e = result.error ?? new Error('Purchase failed');
        if (endedShowings.current === startedIn) setPurchaseError(e);
        onError?.(e);
      }
      // 'cancelled' — stay open, no error shown
    } catch (err: unknown) {
      const e = err instanceof Error ? err : new Error(String(err));
      if (endedShowings.current === startedIn) setPurchaseError(e);
      onError?.(e);
    } finally {
      setPurchasing(false);
    }
  }

  return (
    <Modal visible={visible} onBackdropPress={purchasing ? undefined : onDismiss}>
      <Label variant="lg">{localize(strings.headingKey)}</Label>
      <Label variant="sm" tone="muted">
        {localize(strings.bodyKey)}
      </Label>
      {purchaseError !== null ? <Label tone="danger">{localize(strings.errorKey)}</Label> : null}
      <View>
        <Button
          label={purchasing ? localize(strings.loadingKey) : localize(strings.ctaKey)}
          variant="primary"
          disabled={purchasing}
          onPress={() => {
            void handlePurchase();
          }}
        />
        <Button
          label={localize(strings.dismissKey)}
          variant="ghost"
          disabled={purchasing}
          onPress={onDismiss}
        />
      </View>
    </Modal>
  );
}
