/** @jsxImportSource preact */
import '@shopify/ui-extensions/preact';
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';

const FUNCTIONS_URL = 'https://australia-southeast1-foxtware-rocks.cloudfunctions.net';
const DETAILS_GET_URL = `${ FUNCTIONS_URL }/extEndPeoplevoxOrderDetailsGet`;
const HOLD_SET_URL = `${ FUNCTIONS_URL }/extEndPeoplevoxOrderHoldSet`;
const UNSYNC_URL = `${ FUNCTIONS_URL }/extEndPeoplevoxOrderUnsyncFromShopify`;
const SYNC_URL = `${ FUNCTIONS_URL }/extEndPeoplevoxOrderSyncFromShopify`;
const LOGO_URL = 'https://kitsuchan-446695340286.australia-southeast1.run.app/kitsuchan.png';

export default async () => {
  render(<Extension />, document.body);
};

function gidToId(gid) {
  if (!gid) return '';
  const parts = String(gid).split('/');
  return parts[ parts.length - 1 ] ?? '';
}

async function shopDomainGet() {
  const res = await fetch('shopify:admin/api/graphql.json', {
    method: 'POST',
    body: JSON.stringify({ query: '{ shop { myshopifyDomain } }' }),
  });

  const body = await res.json();
  const shopDomain = body.data?.shop?.myshopifyDomain;
  if (!shopDomain) {
    throw new Error(JSON.stringify(body.errors ?? body, null, 2));
  }

  return shopDomain;
}

async function callEndpoint(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }

  if (res.ok && body?.ok === true) {
    return body.data;
  }

  throw new Error(JSON.stringify(body?.error ?? body ?? { status: res.status, text }, null, 2));
}

function Extension() {
  const { i18n, data } = shopify;

  const orderId = gidToId(data.selected?.[ 0 ]?.id);
  const shopDomainRef = useRef(null);

  const [ view, setView ] = useState('idle');
  const [ details, setDetails ] = useState(null);
  const [ errorText, setErrorText ] = useState('');
  const [ pendingAction, setPendingAction ] = useState(null);

  async function runAction(url, pendingKey, extraPayload = {}) {
    setPendingAction(pendingKey);

    try {
      if (!shopDomainRef.current) {
        shopDomainRef.current = await shopDomainGet();
      }

      const orderDetails = await callEndpoint(url, {
        shopDomain: shopDomainRef.current,
        orderId,
        ...extraPayload,
      });

      setDetails(orderDetails);
      setView(orderDetails.found ? 'found' : 'notFound');
    } catch (err) {
      console.log('pvxOrderBlockError', err);
      setErrorText(err instanceof Error ? err.message : String(err));
      setView('error');
    } finally {
      setPendingAction(null);
    }
  }

  function checkOrder() {
    setView('loading');
    runAction(DETAILS_GET_URL, 'check');
  }

  const isBusy = pendingAction !== null;
  const isFound = view === 'found';

  return (
    <s-admin-block heading={ isFound ? details.orderName : i18n.translate('status-block-heading') }>
      <s-stack direction="block" gap="base">
        { !orderId && (
          <s-banner tone="warning">
            <s-text>{ i18n.translate('status-block-no-order') }</s-text>
          </s-banner>
        ) }

        { orderId && view === 'idle' && (
          <s-stack direction="block" gap="base" alignItems="center">
            <s-image
              src={ LOGO_URL }
              alt="kitsuchan"
              inlineSize="fill"
              aspectRatio="1/1"
              objectFit="contain"
            />
            <s-button variant="primary" onClick={ checkOrder }>
              { i18n.translate('status-block-check') }
            </s-button>
          </s-stack>
        ) }

        { view === 'loading' && (
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-spinner />
            <s-text>{ i18n.translate('status-block-checking', { id: orderId }) }</s-text>
          </s-stack>
        ) }

        { isFound && (
          <s-stack direction="block" gap="base">
            <s-stack direction="block" gap="small">
              <s-text>
                { i18n.translate('status-block-status') }: { details.status ?? '—' }{ details.statusAlert ? ' 🚨' : '' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-service-code') }: { details.serviceType || '—' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-items') }: { details.itemCount } { details.itemCountMatches ? '✅' : '❌' }
              </s-text>
              <s-text>
                { i18n.translate('status-block-on-hold') }: { i18n.translate(details.onHold ? 'status-block-yes' : 'status-block-no') }
              </s-text>
            </s-stack>

            { details.actionsAllowed && (
              <s-stack direction="inline" gap="small">
                <s-button
                  disabled={ isBusy }
                  loading={ pendingAction === 'hold' }
                  onClick={ () => { runAction(HOLD_SET_URL, 'hold', { hold: !details.onHold }); } }
                >
                  { details.onHold ? `${ i18n.translate('status-block-clear') } 🏁` : `${ i18n.translate('status-block-hold') } ✋` }
                </s-button>
                <s-button
                  tone="critical"
                  disabled={ isBusy }
                  loading={ pendingAction === 'delete' }
                  onClick={ () => { runAction(UNSYNC_URL, 'delete'); } }
                >
                  { i18n.translate('status-block-delete') }
                </s-button>
                <s-button
                  disabled={ isBusy }
                  loading={ pendingAction === 'sync' }
                  onClick={ () => { runAction(SYNC_URL, 'sync'); } }
                >
                  { i18n.translate('status-block-sync') }
                </s-button>
              </s-stack>
            ) }
          </s-stack>
        ) }

        { view === 'notFound' && (
          <s-stack direction="block" gap="base">
            <s-text>{ i18n.translate('status-block-not-found') }</s-text>
            <s-stack direction="inline" gap="small">
              <s-button
                disabled={ isBusy }
                loading={ pendingAction === 'sync' }
                onClick={ () => { runAction(SYNC_URL, 'sync'); } }
              >
                { i18n.translate('status-block-sync') }
              </s-button>
            </s-stack>
          </s-stack>
        ) }

        { view === 'error' && (
          <s-text-area
            label={ i18n.translate('status-block-error') }
            value={ errorText }
            rows={ 10 }
            readOnly
          />
        ) }
      </s-stack>
    </s-admin-block>
  );
}
