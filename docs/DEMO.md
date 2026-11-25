# SealBid local demo

This demo runs one complete auction with three MetaMask accounts: a seller, a winning bidder and a bidder who never reveals. It takes about 10 minutes.

**Use test accounts only.** The local node prints private keys that are public knowledge. Never send real funds to them, and never use them on a real network.

## 1. Start the project

Open two PowerShell windows in the repository root.

In the first window, start the local blockchain and leave it running:

```powershell
npm run local:node
```

In the second window, deploy the contract and create three sample auctions:

```powershell
npm run local:deploy
```

Then start the web app in the same window and leave it running:

```powershell
npm run dev:frontend
```

Open <http://localhost:5173> in the browser that has MetaMask. In Brave, first open `brave://settings/wallet` and set **Default Ethereum wallet** to **Extensions (no fallback)**, so Brave's built-in wallet does not take over.

## 2. Set up MetaMask

Do this once. If you restart the node later, see "If something goes wrong".

1. In MetaMask, add a network manually with these values:
   - Network name: `SealBid Local`
   - RPC URL: `http://127.0.0.1:8545`
   - Chain ID: `31337`
   - Currency symbol: `ETH`
2. Switch MetaMask to `SealBid Local`.
3. In the first PowerShell window, find `Account #0`, `Account #1` and `Account #2`, each with a private key.
4. In MetaMask, choose **Add account or hardware wallet**, then **Import account**. Import all three private keys.
5. Rename them `Seller` (#0), `Bidder A` (#1) and `Bidder B` (#2).

## 3. Create the auction as the seller

1. In MetaMask, select **Seller**.
2. In SealBid, select **Connect MetaMask** and approve all three accounts for this site.
3. Check that **Network** says **Local node**.
4. Select **Create auction** and enter:
   - Item description: `Demo clock`
   - Deposit: `0.1`
   - Reserve price: `0.5`
   - Bidding: `3`
   - Reveal: `5`
   - Winner's payment: `5`
5. Select **Create auction** and confirm in MetaMask.

The auction page opens and shows **Bidding open**. As the seller, you see that you cannot bid.

## 4. Place two sealed bids

1. In MetaMask, switch to **Bidder A**. The page updates for that account.
2. Enter `2` in **Your bid (ETH)** and select **Commit sealed bid**.
3. Keep the reveal key file that downloads, then confirm in MetaMask.
4. Switch to **Bidder B**, enter `1`, select **Commit sealed bid**, keep the file and confirm.

The **Bids** section shows two sealed bids. It shows no amounts.

## 5. Reveal one bid

1. Watch the page and act as soon as it shows **Reveal open**. Any bid not revealed before the reveal period ends is forfeited.
2. Switch to **Bidder A**.
3. Select **Reveal bid** and confirm in MetaMask.

The bid list now shows `2 ETH highest` for Bidder A. **Bidder B does nothing.** To demonstrate file recovery, you can clear this site's browser data before revealing and load Bidder A's reveal key file.

## 6. Finalize and verify

1. Wait for the page to show **Ready to finalize**.
2. With any account, select **Finalize auction** and confirm.
3. Select **Verify winner**.

The page shows **Matches the contract**, with Bidder A at 2 ETH.

## 7. Finish the auction

1. Switch to **Bidder A**, select **Pay 1.9 ETH** and confirm. The 0.1 ETH deposit counts toward the 2 ETH bid.
2. Switch to **Bidder B**. The page says the deposit is forfeited because the bid was not revealed.
3. Switch to **Seller**.
4. Select **Claim 0.1 ETH** and confirm.
5. Select **Withdraw 2.1 ETH** and confirm.

The auction shows **Paid**. The event log shows every step, and the seller's MetaMask balance rises by 2.1 ETH minus gas.

## Optional paths

- **Replace a bid:** before bidding closes, enter a new amount as the same bidder. No extra ETH is sent, and a new reveal key downloads.
- **Refund:** add a third bidder who reveals a lower bid. After finalize, that bidder sees **Withdraw refund**.
- **Default:** do not pay as the winner. After the payment window, any account can select **Declare default**, and the seller can withdraw the deposit.

## If something goes wrong

- **The app says the contract is missing:** run `npm run local:deploy` again.
- **The app says the contract is not deployed:** run `npm run local:deploy`, then restart `npm run dev:frontend`.
- **MetaMask shows a nonce error after restarting the node:** in MetaMask, open **Settings**, then **Developer tools**, and clear activity tab data for the account.
- **The reveal button is missing:** check that MetaMask is on the account that placed the bid.
- **The page says MetaMask was not found:** open the app in the browser where MetaMask is installed.
