/** @jsxImportSource preact */
import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useState } from 'preact/hooks';

const ORDER_GET_URL = 'https://australia-southeast1-foxtware-rocks.cloudfunctions.net/extEndPeoplevoxOrderGet';
const ORDER_EDIT_URL = 'https://australia-southeast1-foxtware-rocks.cloudfunctions.net/extEndPeoplevoxOrderEdit';
const LOGO_URL = 'https://kitsuchan-446695340286.australia-southeast1.run.app/kitsuchan.png';

export default async () => {
  render(<Extension />, document.body);
};

function gidToId(gid) {
  if (!gid) return '';
  const parts = String(gid).split('/');
  return parts[ parts.length - 1 ] ?? '';
}

function truthyPvxFlag(value) {
  if (value === true || value === 1) return true;
  if (value === false || value === 0 || value == null || value === '') return false;
  const normalised = String(value).trim().toLowerCase();
  return normalised === 'true' || normalised === '1' || normalised === 'yes';
}

function onHoldFromOrder(order) {
  return truthyPvxFlag(order?.OnHold) || truthyPvxFlag(order?.StopShip);
}

async function getOrder(salesOrderNumber) {
  const res = await fetch(ORDER_GET_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      salesOrderNumber,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok !== true) {
    throw new Error(body.error?.message ?? body.message ?? `HTTP ${ res.status }`);
  }

  return body.data;
}

async function editHold(salesOrderNumber, hold) {
  const res = await fetch(ORDER_EDIT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      orderPayload: {
        SalesOrderNumber: salesOrderNumber,
        OnHold: hold,
        StopShip: hold,
      },
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok !== true) {
    throw new Error(body.error?.message ?? body.message ?? `HTTP ${ res.status }`);
  }

  return body.data;
}

function Extension() {
  const { i18n, data } = shopify;

  const orderId = data.selected?.[ 0 ]?.id ?? '';
  const salesOrderNumber = gidToId(orderId);

  const [ status, setStatus ] = useState('idle');
  const [ onHold, setOnHold ] = useState(null);
  const [ errorMessage, setErrorMessage ] = useState('');
  const [ actionPending, setActionPending ] = useState(false);

  async function checkOrder() {
    if (!salesOrderNumber) return;
    setStatus('loading');
    setErrorMessage('');

    try {
      const order = await getOrder(salesOrderNumber);
      setOnHold(onHoldFromOrder(order));
      setStatus('ready');
    } catch (err) {
      console.log('pvxHoldStatusError', err);
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setStatus('error');
    }
  }

  async function setHold(hold) {
    if (!salesOrderNumber) return;
    setActionPending(true);
    setErrorMessage('');

    try {
      await editHold(salesOrderNumber, hold);
      const order = await getOrder(salesOrderNumber);
      setOnHold(onHoldFromOrder(order));
      setStatus('ready');
    } catch (err) {
      console.log('pvxHoldStatusError', err);
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setStatus('error');
    } finally {
      setActionPending(false);
    }
  }

  const hasOrder = Boolean(salesOrderNumber);
  const isIdle = status === 'idle';
  const isLoading = status === 'loading';
  const isReady = status === 'ready';
  const isError = status === 'error';

  return (
    <s-admin-block heading={ i18n.translate('status-block-heading') }>
      <s-stack direction="block" gap="base">
        { !hasOrder && (
          <s-banner tone="warning">
            <s-text>{ i18n.translate('status-block-no-order') }</s-text>
          </s-banner>
        ) }

        { hasOrder && isIdle && (
          <s-clickable
            padding="base"
            onClick={ () => { checkOrder(); } }
            accessibilityLabel={ i18n.translate('status-block-click-prompt') }
          >
            <s-stack direction="block" gap="base" alignItems="center">
              <s-image
                src={ LOGO_URL }
                alt="kitsuchan"
                inlineSize="fill"
                aspectRatio="1/1"
                objectFit="contain"
              />
              <s-text>{ i18n.translate('status-block-click-prompt') }</s-text>
            </s-stack>
          </s-clickable>
        ) }

        { isLoading && (
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-spinner />
            <s-text>{ i18n.translate('status-block-checking', { id: salesOrderNumber }) }</s-text>
          </s-stack>
        ) }

        { isReady && onHold === true && (
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-text tone="critical">{ i18n.translate('status-block-on-hold-label') }</s-text>
              <s-text>{ i18n.translate('status-block-in-peoplevox') }</s-text>
            </s-stack>
            <s-button
              variant="primary"
              disabled={ actionPending }
              loading={ actionPending }
              onClick={ () => { setHold(false); } }
            >
              { i18n.translate('status-block-clear') }
            </s-button>
          </s-stack>
        ) }

        { isReady && onHold === false && (
          <s-stack direction="block" gap="base">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-text tone="info">{ i18n.translate('status-block-clear-label') }</s-text>
              <s-text>{ i18n.translate('status-block-in-peoplevox') }</s-text>
            </s-stack>
            <s-button
              variant="primary"
              disabled={ actionPending }
              loading={ actionPending }
              onClick={ () => { setHold(true); } }
            >
              { i18n.translate('status-block-hold') }
            </s-button>
          </s-stack>
        ) }

        { isError && (
          <s-stack direction="block" gap="base">
            <s-banner tone="critical">
              <s-text>{ i18n.translate('status-block-error', { message: errorMessage }) }</s-text>
            </s-banner>
            <s-button
              onClick={ () => { checkOrder(); } }
            >
              { i18n.translate('status-block-retry') }
            </s-button>
          </s-stack>
        ) }
      </s-stack>
    </s-admin-block>
  );
}
