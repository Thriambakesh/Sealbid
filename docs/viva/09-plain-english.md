# 9. The core ideas in plain English

Each idea gets an everyday comparison, a short explanation, and a one-line answer you can give in the viva. The other documents have the full detail. Comparisons are only a way in, so always follow up with the real explanation.

---

## Part A: The blockchain

### Where is the blockchain stored?

**Comparison:** a register copied into thousands of notebooks, held by strangers all over the world. Whenever a new page is added, everyone checks it and copies it in.

- There is **no central copy.** Every computer running Ethereum software, called a **node**, keeps its own full copy.
- A copy has three parts:
  - **Blocks:** pages listing every transaction.
  - **Receipts:** what happened when each transaction ran, including its **events**.
  - **State:** the current balances, plus every contract's code and stored data.
- Each block carries a fingerprint (the **state root**) of the whole state. If one copy differed by even one number, its fingerprint would not match, so mistakes and tampering stand out.
- Nodes do not trust each other. Each one **re-runs every transaction itself** and checks it gets the same result.

**For SealBid:** the contract's code and its data (auctions, bids, balances) are in the state. Every commit and reveal is in the blocks, and every event is in the receipts. The local demo chain is different: it lives only in the memory of the program on your laptop, and disappears when that program stops.

> **Viva line:** "No single place. Every Ethereum node stores the blocks, receipts and state, and re-executes every transaction to check them."

### How can everyone access it?

**Comparison:** you can keep your own copy of the register, ask a librarian to look something up for you, or read the public website that displays it.

1. **Run your own node.** It downloads the chain from other nodes and checks everything. You then ask it questions directly. You trust nobody.
2. **Ask an RPC provider,** such as Alchemy or Infura. It runs nodes for you and answers questions over the internet. This is what our app does. It is easy, but you trust the provider.
3. **Use a block explorer,** such as Etherscan, a website showing every transaction and event. It is the easiest option for people.

> **Viva line:** "Anyone can run a node and query it, or use a provider like Alchemy or an explorer like Etherscan that runs nodes for them."

### How can anyone verify the winner?

**Comparison:** an election where every ballot is published once counting starts. Anyone can recount.

- After bidding closes, every revealed bid is public. The reserve price and deposit are public too.
- Anyone can take that list, apply the rule (ignore bids below the reserve or deposit, take the highest, and give a tie to the lower address), and compare their answer with the contract's.
- The **"Verify winner" button just does this for you.** You can do it without our app, on Etherscan or from the raw transactions, where each reveal openly contains its bid and salt.
- For the strongest check, run your own node and replay everything.
- Bids that were never revealed stay hidden forever, but they cannot win, so they do not affect the result.

> **Viva line:** "The button is a convenience. All the inputs are on-chain, so anyone can recompute the winner, even without our app."

### Is SealBid fully decentralized?

**Comparison:** the vending machine is fully automatic and nobody can tamper with it. But you still trust the shop's front door, the sign telling you which machine to use, and whoever delivers the actual item.

**Decentralized:**
- The rules, the money and the results live in a contract that nobody can change.
- There is no administrator.
- Anyone can check the result.

**Not decentralized:**
- **The website:** if hosted on a normal server, that server could change the code it serves.
- **The RPC provider:** one company answers the app's questions.
- **Unverified source code:** our Solidity is not yet verified on Etherscan.
- **Item delivery:** handing over the item happens off-chain.
- **Validators:** they choose what goes into each block.

> **Viva line:** "The auction itself is decentralized: rules, funds and results are in an immutable contract with no admin. The website, RPC provider, unverified source and item delivery still involve trust."

### What is a smart contract?

**Comparison:** a vending machine. Put in the right coins, press the right button, and you get exactly what the rules say. Nobody can argue with it or change it.

- A program stored on the blockchain, which every node runs identically.
- Its code cannot be changed after it is deployed.
- It holds data and money, and only releases money by its own rules.

> **Viva line:** "A program on the blockchain that everyone runs identically and nobody can change. Ours replaces the auctioneer."

### What is a transaction?

**Comparison:** a signed, numbered cheque with instructions attached.

- It says who it is to, how much ETH to send, and which function to run with which inputs.
- It is **signed** with the sender's private key, which proves who sent it.
- It carries a **number (the nonce)** so it cannot be used twice. That is what went wrong in the demo: MetaMask remembered numbers from an old chain.

> **Viva line:** "A signed instruction to call a contract function, numbered so it can't be replayed."

### What are a wallet and a private key?

**Comparison:** the private key is your signature pen, the address is your account number, and MetaMask is the wallet you keep the pen in.

- MetaMask holds the keys on your own device and signs when an app asks.
- It does not hold your money. The money is recorded on the blockchain against your address.
- Losing the private key means losing access for good.

> **Viva line:** "MetaMask stores keys and signs transactions. Funds live on-chain, not in MetaMask."

### What is gas?

**Comparison:** petrol for computation. Every step of a contract burns some.

- Every operation costs gas. Storing new data costs the most.
- You pay gas even if your transaction fails, because the work was still done.
- Gas stops infinite loops and spam.

> **Viva line:** "The cost of computation. Storing new data is the most expensive part, which is why our first reveal costs the most."

### What is an event?

**Comparison:** a public notice pinned up every time something happens.

- A log entry the contract writes when something happens, such as a bid revealed or an auction finalized.
- Apps and websites read events. Contracts cannot.
- SealBid's event log and "Verify winner" are built from events.

> **Viva line:** "A public log entry. It's how anyone can see the auction's history."

### Local node, testnet or mainnet?

| | Comparison | What it is |
|---|---|---|
| Local node (Hardhat) | A practice board in your own room | A private chain on your laptop with fake money, which disappears when stopped |
| Sepolia testnet | A public rehearsal | A real public network with free test ETH |
| Mainnet | Opening night | The real network, with real money |

> **Viva line:** "We tested locally, then deployed to Sepolia, the public testnet, and ran a real auction there."

---

## Part B: The auction

### Why can't you just send your bid?

**Comparison:** shouting your bid in a room where everyone can hear before bidding closes.

- Everything on a blockchain is public, including transactions waiting to be included.
- Anyone could see your bid and bid one wei more.

### What is commit-reveal?

**Comparison:** you put your bid in a sealed envelope and hand it in. After bidding closes, you open it in front of everyone, and they check it is the same envelope.

- **Commit:** send only a "fingerprint" (hash) of your bid. Nobody can work the bid out from it.
- **Reveal:** later, send the bid itself. Anyone can recompute the fingerprint and check it matches, so you cannot change your bid.

> **Viva line:** "Like a sealed envelope: the hash hides the bid during bidding and proves we didn't change it when we reveal."

### Why the salt?

**Comparison:** bids are like PINs, short enough to guess. A salt is a long random secret added to the envelope so guessing is hopeless.

- Without a salt, someone could fingerprint 1 ETH, 1.1 ETH and so on until one matched yours.
- The browser generates 32 random bytes, so there are far too many possibilities to try.

> **Viva line:** "Without a random salt, bids could be guessed by hashing likely amounts."

### Why the same deposit for everyone?

**Comparison:** if people paid different booking fees, the size of the fee would hint at how much they plan to spend.

- An identical deposit reveals nothing about the bid.
- Bidders who never reveal lose it, so there is a reason to reveal.

> **Viva line:** "A variable deposit would leak the bid. A fixed one hides it and still punishes not revealing."

### Why does a tie go to the lower address?

**Comparison:** a tie broken by alphabetical order, not by who reached the desk first, so the person controlling the queue cannot pick the winner.

- The block's proposer decides the order of transactions.
- If "first reveal wins" decided ties, the proposer could choose the winner.
- "Lower address wins" gives the same answer in any order.

> **Viva line:** "So transaction order, which a validator controls, can't decide a tie."

### Where does the money go?

| Who | What happens to them |
|---|---|
| Winner | Pays the bid minus the deposit, and the deposit counts toward the price |
| Losing bidder who revealed | Gets the deposit back |
| Bidder who never revealed | Loses the deposit to the seller |
| Winner who doesn't pay in time | Loses the deposit to the seller |
| Seller | Withdraws the winning bid, plus any forfeited deposits |

Nobody is paid automatically. Everyone **withdraws** their own money, so one broken account cannot block the others.

### Fund binding: what SealBid doesn't do

**Comparison:** a deposit to view a house does not prove you can afford the house.

- SealBid's small deposit does not prove the winner has enough for their bid.
- The base paper solves this ("fund binding") with special one-time addresses and zero-knowledge proofs.
- SealBid makes the trade-off the base paper describes: it hides the maximum bid, but does not guarantee payment. A winner who does not pay loses their deposit.

> **Viva line:** "We hide the maximum bid but don't prove the winner can pay. The base paper solves that with one-time addresses and DECO."

---

## Part C: Concurrency

### Serial vs parallel

**Comparison:** one cook making every dish in order, versus eight cooks working at once.

- Ethereum nodes are the single cook: they run a block's transactions one after another, so every node gets the same result.
- Our engine tests what happens with several cooks working in parallel.

> **Viva line:** "Ethereum runs transactions one by one. Our engine shows how much faster parallel execution could be, safely."

### What is a conflict?

**Comparison:** two cooks reaching for the same pan. Cooks using different pans never clash.

- Two transactions conflict when they touch the same data and at least one changes it.
- In SealBid, the "shared pan" is each auction's highest bid.
- Bids in different auctions never conflict, and commits never conflict, because each bidder writes only their own data.

### What is optimistic concurrency control (OCC)?

**Comparison:** editing a shared document offline. When you sync, if nobody else changed the parts you relied on, your edits go in. If they did, you redo your edit on the new version.

1. Each transaction runs freely, noting what it read and keeping its changes private.
2. To finish, it checks: has anything I read changed since I read it?
3. If not, its changes are saved. If so, it **aborts** and runs again with fresh data.

> **Viva line:** "Run optimistically, check what you read is still current, then commit, or redo it if something changed."

### Why is the result still correct?

**Comparison:** every edit that gets saved was made on the latest version, so the final document is exactly what you would get by doing the edits one at a time in the order they were saved.

- A transaction is saved only if everything it read is still current.
- So the outcome always equals running them one by one in the order they were saved.
- Our test replays every parallel run one at a time in that order, and gets exactly the same final state, every time.

> **Viva line:** "A transaction commits only if its reads are still current, so the result always equals some serial order. The test checks it."

### What do speedup and aborts mean?

- **Speedup:** how many times faster parallel is, on the same block. 3.6 times means it took about a quarter of the time.
- **Aborts:** how many times a transaction had to redo its work, which is wasted effort.

### Why not 8 times faster with 8 threads?

**Comparison:** eight cooks still have to share the pans, wait for each course to finish before starting the next, and sometimes redo a dish.

- Some transactions conflict and must redo work.
- The engine waits at the end of each phase before starting the next.
- Python lets only one thread run Python code at a time, called the GIL. Only the hashing truly runs in parallel.
- The laptop mixes faster and slower cores.

> **Viva line:** "Conflicts, the pause between phases, and Python's GIL. We still got 3.5 to 4.2 times with 8 threads."

### Why did a busy auction barely slow it down?

**Comparison:** a hundred people check the leaderboard, but only the few who beat the leader actually change it. Checking does not get in anyone's way. Changing it does.

- Most reveals in a busy auction only **read** the highest bid. They write it only if they take the lead.
- At 90% conflict, only about 4 of 29 reveals in the busy auction took the lead, so few transactions clashed.
- Speedup only fell from 3.69 to 3.48 times.

> **Viva line:** "Only reveals that take the lead write the shared value, so most transactions don't actually clash."

### Amdahl's law

**Comparison:** if a quarter of a job can only be done by one person, then however many helpers you add, the job can never be more than four times faster.

- The formula: speedup = 1 / (serial part + parallel part ÷ threads).
- Our results beat this estimate, because it wrongly assumed every busy-auction transaction had to run on its own.

### OptSmart's block graph

**Comparison:** the head chef writes down which dishes had to wait for which, so the next kitchen can cook the same meal in parallel without any clashes.

- The miner, who builds the block, records which transactions depended on which.
- Validators, who check the block, use that record to run in parallel with no conflicts and no redoing.
- Our engine does not build this yet. It is a planned next step.

### Conthereum's approach

**Comparison:** planning a seating chart before the party, so people who would argue are never put at the same table, instead of separating them once they start arguing.

- It works out in advance which transactions **might** conflict, and schedules them never to overlap. Nothing ever has to be redone.
- The catch is caution. It must separate transactions that only **might** clash. It would make every reveal in an auction wait in line, even though most would not actually clash.
- That is why the optimistic approach suits SealBid.

> **Viva line:** "Conthereum plans around possible conflicts in advance. OCC only pays for conflicts that actually happen, which suits SealBid better."
