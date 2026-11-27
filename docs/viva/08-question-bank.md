# 8. Question bank

Practise by covering the answers. Answer aloud in your own words, then check. The document in brackets after each heading explains the topic in full.

## A. The project in general

**What is SealBid, in one sentence?**
A sealed-bid auction on Ethereum where a smart contract replaces the auctioneer, using commit-reveal with a fixed deposit, plus a Python engine that runs auction transactions in parallel.

**What problem does it solve?**
A sealed-bid auction normally needs a trusted auctioneer to keep bids secret and pick the winner honestly. SealBid removes that trust: the rules run in public code that nobody can change.

**Why is a sealed-bid auction hard on a blockchain?**
Everything is public, including pending transactions. A plain bid would be visible before bidding closed, so others could bid one wei more.

**What are the main parts?**
The Solidity contract with 130 tests, a React web app using MetaMask, a deployment on Sepolia with a recorded live auction, and the Python concurrency engine with benchmarks.

**What type of auction is it?**
First-price sealed-bid: the winner pays their own bid.

**What would you do with more time?**
The block graph and concurrent validator from OptSmart, a differential test against the real contract, benchmark work scaled to each function's measured gas, and verifying the contract on Etherscan.

## B. Blockchain basics [01]

**What does a hash function guarantee?**
The same input always gives the same output. You cannot work back from the output to the input. You cannot find two inputs with the same output.

**What is a digital signature, and why does it matter here?**
Proof that the holder of a private key approved a message. Every SealBid transaction is signed, so the contract knows the sender (`msg.sender`) for certain, and the sender cannot deny it later.

**What is a transaction nonce for?**
It is a per-sender counter, so the same signed transaction cannot be replayed.

**What is the mempool, and why does it matter for auctions?**
The pool of pending transactions, which anyone can read. A plain bid would be seen there, and a reveal could be copied. SealBid's hash includes the bidder's address, so a copied reveal fails.

**What is gas, and why does it exist?**
The unit of computation cost. It stops infinite loops and spam, and pays validators.

**Does a reverted transaction cost anything?**
Yes. Its changes are undone, but the sender still pays for the gas used.

**What is the difference between an EOA and a contract account?**
An externally owned account is controlled by a private key, such as a MetaMask user. A contract account is controlled by its code, and has its own storage.

**What is an event, and can a contract read one?**
A log entry attached to a transaction. Apps and explorers read events. Contracts cannot.

**Who orders transactions in a block?**
The proposer, a validator chosen for that 12-second slot. That is why SealBid's tie rule does not depend on order.

**Can the proposer manipulate `block.timestamp`?**
Under proof of stake, the timestamp is fixed by the slot, so no. A proposer can delay or leave out transactions, which is why reveal censorship is a stated limitation.

**What is a testnet, and why use Sepolia?**
A network with free test ETH, where contracts behave like they would on mainnet. Sepolia is Ethereum's main public testnet.

**What does MetaMask do, and what does the RPC provider do?**
MetaMask holds keys and signs transactions. The RPC provider, such as Alchemy, answers reads and broadcasts signed transactions.

## C. Design and rules [02]

**Walk me through an auction.**
The seller creates it with two deadlines, a deposit, a reserve and a payment window. Bidders commit a hash with the deposit until T1, then reveal bid and salt until T2. Anyone finalizes after T2. The winner pays the bid minus the deposit within the window. Losers withdraw refunds, and the seller claims forfeits and withdraws.

**Why does the commitment need a salt?**
Bids are guessable numbers. Without a random salt, anyone could hash likely bids until one matched.

**Why is the deposit fixed?**
A variable deposit would hint at the bid. A fixed deposit says nothing about it, and losing the deposit discourages not revealing.

**Why do ties go to the lower address?**
The result does not depend on transaction order, so the proposer cannot decide a tie. A test reveals equal bids in both orders and gets the same winner.

**Why must a bid cover the deposit to win, as well as the reserve?**
The winner pays "bid minus deposit". A winning bid below the deposit would make that negative and break payment. It was one of the 10 approved refinements.

**Can a bidder change their bid?**
Yes, before T1, by replacing the commitment without paying again. Never after T1.

**What happens to a bidder who never reveals?**
They lose the deposit. The seller claims it with `claimForfeits`.

**What if the winner does not pay?**
After the payment window, anyone can call `declareDefault`. The winner's deposit goes to the seller, and the auction ends as defaulted.

**What if nobody bids above the reserve?**
Finalize records "no winner", and every valid revealer can withdraw their deposit.

**What if nobody calls finalize?**
Funds stay locked until someone does. Anyone can call it, and losers and the seller both have a reason to.

**Why can't the seller bid?**
It stops the obvious form of shill bidding. It cannot stop the seller using a second address.

**Why one contract for many auctions?**
Simpler to deploy and verify, one place for every event, and no factory needed.

## D. Security [02, SECURITY.md]

**Name the security properties and how each is provided.**
- Confidentiality: only a salted hash is sent.
- Integrity: commits close at T1, and a reveal must match the hash.
- Authentication: `msg.sender` is in the hash.
- Authorization: role checks.
- Non-repudiation: signed transactions and events.
- Verifiability: public events and "Verify winner".
- Partial privacy: pseudonymous addresses.
- Collusion resistance: four precise guarantees.

**Define collusion resistance in SealBid.**
Four guarantees: no early visibility of bids, no copying or replaying commitments, no influence through ordering, and no auctioneer who could change bids or results. It does not stop off-chain price agreements, seller shill bids, or censorship.

**How do you prove each property?**
Each has named tests, mapped in `docs/SECURITY.md`. For example, a test checks that a commit transaction's data does not contain the bid, and that two different bids send the same ETH.

**Why does the hash include the chain ID and contract address?**
So a commitment cannot be replayed on another network or another deployment. A test deploys on a second chain with a different chain ID, and the commitments differ.

**What is reentrancy, and how is it prevented?**
A malicious contract calling back in while being paid. Both ETH-sending functions update their state before sending, and use OpenZeppelin's `ReentrancyGuard`. An attacker contract in the tests proves it.

**Why pull payments?**
One address that rejects ETH cannot block everyone else, and there is no loop over users.

**Can anyone change the rules or results?**
No. The contract has no administrator function. A test checks the full list of state-changing functions.

**What is the biggest weakness?**
Shill bidding. A seller can bid high from a second address, refuse to pay, and recover the deposit, because forfeits go to the seller. There is also no fund binding.

**Could a bidder commit several bids and reveal only the useful one?**
Not from one address, because each address has one commitment. From several addresses, yes, at the cost of losing the deposits of the bids they do not reveal. This is the selective non-reveal limitation.

**Is privacy complete?**
No. Bidders are pseudonymous addresses, and every revealed bid becomes public, including losing ones.

## E. The contract, storage and gas [03]

**Where is a bid stored?**
In the `bids` mapping at slot 3. `bids[id][bidder]` lives at `keccak256(bidder, keccak256(id, 3))`, and uses three slots: commitment, amount, and the packed flags.

**What is storage packing?**
Solidity places small fields together in one 32-byte slot. For example, `seller` (20 bytes), `commitDeadline` (8 bytes) and `status` (1 byte) share one slot.

**Why are timestamps `uint64`?**
So they pack together, and so `finalizedAt + paymentWindow` cannot overflow when added as `uint256`.

**Why is the first commit 19,217 gas more than replacing it?**
A first commit reads the deposit (2,100 gas for the first access) and fills an empty slot (20,000). A replacement skips the deposit read and changes an existing value (2,900). The difference is 19,200, and the measured difference is 19,217.

**Why is the first eligible reveal 17,112 gas more than one that replaces the leader?**
Filling the empty `highestBid` slot costs 20,000, and changing it costs 2,900. That is a 17,100 difference.

**How does SealBid's gas compare with the base paper?**
- First commit: 51,161 gas against the paper's 110,928.
- Reveals: 78,736 to 106,184 against the paper's 83,119.

The paper's figure is its simple-deposit baseline from Table III, so the deposit mechanisms differ. This compares equivalent operations, not identical designs.

**Why is `finalize` cheap?**
The highest bid is updated during each reveal, so `finalize` only records the result. It has no loop.

**Why custom errors?**
They are cheaper than text messages, and tests can check the exact reason for a revert.

**Why `abi.encode` and not `abi.encodePacked`?**
`encodePacked` can give two different inputs the same bytes. `abi.encode` pads every value to 32 bytes, so it cannot.

**Why SHA-256 and not Keccak-256?**
To match the base paper. Keccak-256 would be slightly cheaper.

**Is there any loop in the contract?**
Only in `claimForfeits`, and it is limited to 100 addresses.

**How big is the contract?**
7,179 bytes deployed, with 9 state-changing functions and 29 custom errors.

## F. Testing [03]

**How many tests are there, and what kinds?**
130 contract tests (87 unit, 15 attack, 15 security, 9 shared-logic, 3 commitment, 1 setup) and 27 engine tests.

**How do you test exact deadlines?**
Hardhat's time helpers set the next block's timestamp exactly, so tests run at T1, T1+1, T2 and T2+1.

**How does the reentrancy test work?**
An attacker contract tries to call `withdrawRefund` again when it receives ETH. The test checks it got exactly one deposit, and that the second call failed with `ReentrancyGuardReentrantCall`.

**How do you know the browser and the contract compute the same hash?**
A test compares the TypeScript helper with the contract's `computeCommitment` for several inputs, including extreme values. The Python engine is checked against the same Solidity values.

**How do you know no money gets stuck?**
A test runs a complete auction and checks the contract ends with exactly 0 ETH. The MetaMask demo confirmed the same on the local node.

**Were the gas numbers typed by hand?**
No. A script reads them from transaction receipts and writes `gas.md`. Two runs gave identical results.

## G. The web app and deployment [04]

**How does a bid get from the browser to the chain?**
1. The browser makes a random salt.
2. It computes the hash.
3. It saves and downloads the reveal key.
4. It simulates the call.
5. MetaMask signs it.
6. A validator includes it in a block.
7. Every node executes `commitBid`.

**Why save the reveal key before sending the transaction?**
If the browser closed after signing, the bid would be on-chain with no way to reveal it.

**Why are reveal keys stored per commitment?**
So replacing a bid creates a new key without deleting the old one. A replacement that fails cannot destroy the key for the bid still on-chain.

**What does "Verify winner" do?**
It recomputes the winner in the browser from public reveal events, using the contract's rule, and compares the result with the contract.

**Why simulate a transaction before MetaMask opens?**
To show a readable error, such as "Bidding has closed", before the user signs anything. It simulates against the next block, because that is the time the real transaction will see.

**Why does the local node mine a block every 2 seconds?**
Otherwise the chain's clock only moves when a transaction arrives, and deadlines would never seem to pass.

**What went wrong on Sepolia, and how was it fixed?**
The free Alchemy plan allows only 10 blocks per event request, so the event log failed and "Verify winner" compared against zero events. The app now fetches history in 10-block pieces, and only enables "Verify winner" once the history has loaded.

**Why did Sepolia use more gas than the local tests?**
Operations that store new data cost much more there: 7 times as much for deployment, against 1.2 times for finalize. The local network simulates the `osaka` rules. The exact cause was not confirmed, so the figures are reported separately.

**Where is the private key for deployment?**
In `.env`, which git ignores. It belongs to a test-only wallet.

**Is the app secure if hosted publicly?**
The Sepolia RPC URL is visible in the browser. That is fine for a free key in a local demo, but public hosting would need a restricted key.

## H. Concurrency basics [05]

**Why do blockchains execute transactions serially?**
Every node must reach exactly the same state. Running in block order is the simplest way to guarantee that.

**What is a race condition?**
A result that depends on timing. For example, two threads both reading 5 and both writing 6, losing an update.

**When do two transactions conflict?**
When they access the same data and at least one writes it.

**What is serializability?**
A parallel result that equals some one-at-a-time order of the same transactions.

**Locks or optimistic concurrency, and when is each better?**
Locks wait in advance, which is good when conflicts are common. Optimistic concurrency runs freely and checks afterwards, which is good when conflicts are rare. It wastes work on aborts.

**What is opacity?**
Even transactions that later abort only ever see consistent data. It is stronger than serializability.

**State Amdahl's law.**
Speedup = 1 / (s + (1 − s) / N), where s is the serial fraction and N the number of threads. It can never exceed 1/s.

**What is the GIL, and how did you work around it?**
Python lets only one thread run Python code at a time. The simulated work is SHA-256 hashing, which releases the GIL, so threads really run in parallel during it.

## I. The engine and results [06]

**What does the engine do?**
It runs blocks of SealBid transactions with a Python copy of the contract, both serially and with OCC on several threads, and compares speed and results.

**How does OCC work in your engine?**
Each thread runs a transaction while recording read versions and buffering writes. Under one commit lock, it checks that every version is unchanged. If so it commits. If not, it aborts and reruns.

**Walk through a conflict.**
Two reveals both read `highestBid` at version 1. Alice's commits first and writes 3 ETH, which makes it version 2. Bob's validation sees version 2, so he aborts. He reruns, reads 3 ETH, finds his 2 ETH is lower, writes nothing to the highest bid, and commits.

**How do you know OCC gives the right answer?**
A transaction commits only if everything it read is still current, so it behaves as if it ran alone at that moment. The test replays each OCC run serially in commit order, and requires the same state hash and the same result for every transaction. It runs for 12 seeds at 1, 2, 4, 8 and 16 threads, and a separate test confirms conflicts really happened.

**Why does a reverted transaction's read set still count?**
Its failure depended on the values it read. If those change, it might succeed instead.

**Can OCC deadlock?**
No. There is one lock, held only briefly, and a transaction only aborts because another committed, so the system always makes progress.

**Why the global commit lock? Is it a bottleneck?**
It keeps validation and commit atomic and simple. It is held only to compare a few versions and apply a few writes, while the expensive execution happens outside it.

**Why simulated work, and why split it in two?**
The Python contract logic takes microseconds, while real execution takes longer. Hashing for about 1 ms models that. It is split before and after the contract logic, because real execution reads storage throughout a transaction. With all the work first, conflicts almost never happened.

**What did experiment A show?**
Speedup grows with block size, from 2.60 times at 49 transactions to 4.18 at 498. Small blocks waste time waiting at the end of each phase.

**What did experiment B show?**
Speedup rose to 3.62 times at 8 threads, then fell to 3.07 at 16, as aborts rose from 8.9 to 15.8 per block. With one thread, OCC's overhead made it 0.98 times serial.

**Why were 8 threads faster than 16?**
More aborts, Python logic holding the GIL, and the laptop's mix of fast and slow cores.

**What did experiment C show, and why?**
Speedup only fell from 3.69 to 3.48 times between 10% and 90% conflict, while aborts more than doubled. Commits and finalizes never conflict, and a reveal only writes the shared highest bid when it takes the lead. At 90%, only 3.9 of 29 hot-auction reveals did.

**Why did you beat the Amdahl estimate?**
The estimate assumed every hot-auction transaction must run serially. Most of them do not write anything others read.

**How do your results compare with OptSmart and Conthereum?**
- OptSmart (PDP 2019): average miner speedups of 3.6 and 3.7 times, with C++ on 56 threads. Ours is a similar size, 3.5 to 4.2 times with 8 threads.
- Conthereum: 2.72 to 4.73 times in attestor mode at 8 cores, computed from its schedule, which brackets ours.

**Does the engine make Ethereum faster?**
No. It runs outside the EVM with simulated work. It shows what parallel execution could achieve for this workload.

## J. The papers [07]

**What does the base paper propose?**
A sealed-bid auction with fund binding that keeps the maximum bid hidden. Bidders send funds to a one-time `CREATE2` address that looks like any normal transfer, and prove the balance with DECO, a zero-knowledge proof over TLS to Etherscan.

**What is fund binding?**
A guarantee that the winner actually has the money for their bid, and that it is taken when they win.

**What is the difference between the small-deposit and simple-deposit methods?**
Simple deposit means depositing at least your bid: the money is guaranteed, but the largest deposit leaks an upper bound on the top bid. A small deposit can be lost for misbehaving, but proves nothing about payment. SealBid uses a small fixed deposit.

**Where do 110,928 and 83,119 come from?**
Table III of Chin et al. (arXiv version), for commit and reveal under the simple-deposit method, which they built on their own contract.

**Why didn't SealBid implement fund binding?**
It needs DECO and an oracle network, which were out of scope. The brief listed it as a known limitation.

**What does ZeroAuction propose?**
Delayed execution: the blockchain only accepts encrypted transactions, and decrypts and executes them after a fixed delay. Bidders send one transaction and no deposit.

**Why couldn't you build ZeroAuction?**
It needs a change to the blockchain itself, such as threshold encryption among validators. Sepolia does not offer that.

**What drawbacks of deposits does ZeroAuction list?**
Two rounds of interaction, storing commitments, a financial barrier, funds at risk, choosing the amount, non-reveal, censored reveals, and locked funds.

**How does OptSmart work?**
The miner runs transactions in parallel with optimistic STM, BTO or MVTO, and records conflicts in a block graph stored in the block. Validators re-execute in parallel following the graph, with no aborts.

**What is the difference between BTO and MVTO?**
BTO keeps one version per object and aborts out-of-order accesses. MVTO keeps several versions, so readers can often read an older one instead of aborting, giving fewer aborts on workloads that mostly read.

**What were OptSmart's results?**
- PDP 2019: average miner speedups of 3.6 times (BTO) and 3.7 times (MVTO), and decentralized validators of 40.8 and 47.1 times.
- Journal version: miners of 4.49 and 5.21 times, and validators of 7.68 and 8.60 times.

**How does Conthereum work?**
Static analysis finds which functions might conflict. Gas estimates predict execution times. A greedy scheduler places transactions on cores so that conflicting ones never overlap, and nothing ever aborts.

**Are Conthereum's speedups measured?**
No. They are computed from the scheduler's plan using estimated times. The paper lists EVM integration as future work.

**Which approach suits SealBid better, OCC or Conthereum's?**
OCC. Static analysis would serialize every reveal in an auction, because any of them might write the highest bid. OCC only serializes the reveals that actually do.

## K. Limitations, future work and curveballs

**What does the project not do?**
No fund binding, no protection against shill bidding or off-chain collusion, no block graph or validator, no opacity, and the engine runs outside the EVM.

**Your engine has no opacity. Is that a correctness problem?**
No. A transaction that saw inconsistent values always fails validation, so it never commits. Any error those values cause is caught and retried. Opacity would prevent the error, but the final result is still serializable, as the tests check.

**If you had a block graph, what would it give you?**
Validators could re-execute the block in parallel without aborts and get the same state. That is OptSmart's validator.

**Why didn't you use multiprocessing?**
Processes do not share memory, and OCC needs one shared state and one commit lock.

**Why is the speedup not 8 times with 8 threads?**
Python logic holding the GIL, a pause at the end of each phase, aborted work, and the commit lock.

**Isn't the 1 ms of simulated work arbitrary?**
Yes, it is a modelling choice, recorded with its calibration. Speedup depends on it, which is why the results state it clearly. NEXT item 3 would scale the work to each function's measured gas.

**Could a validator steal a bid by reading the reveal in the mempool?**
They would see the bid, but the commitment is bound to the bidder's address, so nobody else can use it. By then bidding has closed, so the information cannot change anyone's bid.

**What happens if the same person wins two ties?**
The lower address always wins a tie. A bidder could generate low addresses in advance to gain an edge, which is listed as a limitation.

**How would you deploy this for real?**
Audit the contract, verify the source on Etherscan, use a restricted RPC key, host the frontend publicly, and consider fund binding or a runner-up fallback.

**What did you learn that surprised you?**
Two things:
- Conflict share alone does not predict OCC performance. What matters is how often transactions write data others read.
- The same contract can use very different gas on different networks.
