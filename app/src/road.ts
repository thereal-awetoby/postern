import { mixFetch, setupMixTunnel } from '@nymproject/mix-fetch';

// This runs in a hidden frame and does nothing by itself. The page around it sends its requests through here.
Object.assign(window, { nym: { mixFetch, setupMixTunnel } });
