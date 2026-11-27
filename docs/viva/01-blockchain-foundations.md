# 1. Blockchain foundations from scratch

This document explains every blockchain idea SealBid depends on, assuming no prior knowledge. Each section ends with where the idea appears in SealBid.

## 1.1 Why a blockchain at all

A normal auction needs a trusted auctioneer, who keeps bids secret, picks the winner honestly and handles the money. Everyone has to trust that person.

A blockchain is a shared record that many independent computers keep identical copies of. Nobody owns it, and changing past entries would require overpowering the whole network. A **smart contract** is a program stored on the blockchain that every computer runs the same way. If the auction rules live in a smart contract, nobody needs to be trusted: the rules run exactly as written, in public, and nobody can change them afterwards.

**In SealBid:** the `SealBidAuctionHouse` contract replaces the auctioneer.

## 1.2 Hash functions

A **hash function** turns any input into a fixed-size output, such as 32 bytes, that looks random. Good cryptographic hash functions have three properties:

- **Deterministic.** The same input always gives the same output.
- **One-way.** Given an output, you cannot work out the input, except by guessing inputs and checking.
- **Collision-resistant.** You cannot find two different inputs with the same output.

Ethereum uses two hash functions:
- **Keccak-256** is built into the EVM as an instruction, and is used for addresses, storage locations and events.
- **SHA-256** is available as a "precompile", a built-in contract at a fixed address that is cheap to call.

**In SealBid:** the commitment is `sha256(abi.encode(chain ID, contract address, auction ID, bidder, bid, salt))`. SHA-256 matches the base paper. Storage locations for mappings are computed with Keccak-256.

## 1.3 Keys, addresses and signatures

Each user has a **private key**, a secret 256-bit number. From it comes a **public key**, and from that an **address**: the last 20 bytes of the Keccak-256 hash of the public key. The address is like an account number, and the private key is like the only pen that can sign for it.

A **digital signature** (ECDSA on the secp256k1 curve, in Ethereum) proves that the owner of a private key approved a specific message. Anyone can check the signature against the address, but nobody can forge it without the key.

**In SealBid:** MetaMask signs every transaction. The contract learns the signer as `msg.sender` and trusts it completely. That is the basis for authentication and non-repudiation.

## 1.4 Transactions

A **transaction** is a signed instruction. Its main fields are:

| Field | Meaning |
|---|---|
| `to` | The address being called: a person or a contract |
| `value` | ETH sent along with it |
| `data` | Which contract function to call, and its arguments, encoded with the ABI |
| `nonce` | A counter per sender, so the same transaction cannot be replayed |
| `chainId` | Which network it is for, so it cannot be replayed on another chain (EIP-155) |
| Gas limit and fees | The most computation the sender will pay for, and the price per unit |
| Signature | Proves who sent it |

Before a transaction is included in a block, it waits in the **mempool**, where anyone can read it. That is why a plain bid would be visible, and why someone could try to copy a pending transaction ("front-running").

**In SealBid:** `commitBid` sends the deposit as `value` and the commitment in `data`. Attack 11 shows that copying someone's pending reveal gains nothing, because the hash contains the original bidder's address.

## 1.5 Blocks and consensus

Transactions are grouped into **blocks**. Each block contains the hash of the previous block, so the blocks form a chain, and changing an old block would change every later hash.

Since "The Merge" in September 2022, Ethereum uses **proof of stake**. **Validators** lock up ETH as a stake. In each 12-second slot, one validator is chosen to **propose** a block, and others **attest** that it is valid. A block is considered final after about two epochs (64 slots), or roughly 13 minutes. A validator who cheats can lose stake.

Every node re-executes every transaction in a block, in order, to check the result. That is how everyone agrees on the state, and it is also why execution is serial today. Document 05 covers this.

**In SealBid:** the proposer chooses the order of transactions in a block. That is why the tie rule must not depend on order. The proposer could also leave out (censor) a reveal, which is a stated limitation.

## 1.6 Ethereum accounts and state

There are two kinds of account:
- **Externally owned accounts** are controlled by a private key. These are people, such as MetaMask users.
- **Contract accounts** are controlled by their code, and hold that code plus their own **storage**.

The Ethereum **state** is every account's balance, plus every contract's code and storage. A transaction changes the state. Contract storage is a large table of 32-byte slots, and it is expensive to write.

**In SealBid:** the auction house stores every auction and bid in its storage, and holds all deposits and payments in its ETH balance.

## 1.7 The EVM and smart contracts

The **Ethereum Virtual Machine (EVM)** is the computer every node simulates. Contracts are written in **Solidity**, compiled to EVM bytecode, then deployed in a transaction. After deployment, their code cannot change.

Inside a function call, a contract can read:
- `msg.sender`: who called it.
- `msg.value`: how much ETH was sent.
- `block.timestamp`: the block's time. Under proof of stake, it is fixed by the block's 12-second slot, so a proposer cannot shift it. Under the older proof of work, miners had a little freedom to adjust it.
- `block.chainid`: which network it is on.

The **ABI (Application Binary Interface)** describes a contract's functions, events and errors, so programs can encode calls and decode results.

**In SealBid:** every deadline uses `block.timestamp`, every role check uses `msg.sender`, and the frontend uses the ABI in `shared/abi.ts`.

## 1.8 Gas and fees

Every EVM operation costs **gas**. Gas exists so that infinite loops end, and so that using the network costs something, which stops spam.

- The **gas limit** is the most a transaction can use. If it runs out, the transaction fails.
- **Gas used** is what it actually consumed.
- The fee is gas used times the gas price. Since EIP-1559 (August 2021), that price is a base fee, which is burned, plus an optional tip to the validator.
- A reverted transaction undoes its changes, but still pays for the gas it used.
- Every transaction pays a 21,000 base cost.
- Writing a new storage value is one of the most expensive operations, at 20,000 gas.

**In SealBid:** this is why the gas report matters, and why the costliest reveal (106,184 gas) is the one that writes the highest bid for the first time.

## 1.9 Reverts, errors and events

If a rule in a contract fails, the contract **reverts**. Every change made during that call is undone, as if it never happened. Solidity **custom errors**, such as `CommitPhaseOver()`, give the reason cheaply.

**Events** are log entries attached to a transaction. Contracts cannot read them, but apps and block explorers can. They are the public history of what happened.

**In SealBid:** 29 custom errors explain every failed rule, and events power the event log and the "Verify winner" button.

## 1.10 Reentrancy

When a contract sends ETH to another contract, the receiver's code runs. A malicious receiver can call back into the sender before the first call has finished. If the sender has not updated its state yet, it might pay twice. This is **reentrancy**, the bug behind the 2016 DAO attack.

The two standard defences:
- **Checks, effects, interactions.** Check the rules, update the state, and only then send ETH.
- **A reentrancy guard.** A flag that rejects a second entry while a call is in progress.

**In SealBid:** both functions that send ETH use both defences. Attack 9 proves an attacker contract cannot withdraw twice.

## 1.11 Networks, nodes and tools

| Network | What it is | Chain ID |
|---|---|---|
| Ethereum mainnet | The real network, with ETH of real value | 1 |
| Sepolia | A public test network with free test ETH from faucets | 11155111 |
| Hardhat | A simulated chain on your own computer, for development | 31337 |

- An **RPC provider**, such as Alchemy, runs Ethereum nodes and answers apps' questions, such as "what is in this storage slot?" or "send this signed transaction".
- A **block explorer**, such as Etherscan, shows every transaction and contract publicly.
- A **wallet**, such as MetaMask, holds private keys and signs transactions when an app asks.

**In SealBid:** we used Hardhat for testing and the local demo, and Sepolia with Alchemy for the public deployment. Every Sepolia transaction links to Etherscan.

## 1.12 Auctions from scratch

| Auction type | How it works | Winner pays |
|---|---|---|
| English (open, rising) | Bidders raise the price in public until one remains | Their last bid |
| Dutch (open, falling) | The price falls until someone accepts | That price |
| First-price sealed-bid | Each bidder submits one secret bid | Their own bid |
| Second-price sealed-bid (Vickrey) | Each bidder submits one secret bid | The second-highest bid |

**SealBid is a first-price sealed-bid auction.**

**Why sealed bids are hard on a blockchain.** Everything on a blockchain is public, including pending transactions. If you sent your bid in plain form, everyone would see it before bidding closed, and could bid one wei more.

## 1.13 Commit-reveal

The standard answer is **commit-reveal**:

1. **Commit.** Send only `hash(bid, salt)`. The hash hides the bid, and you cannot change it later without the hash changing.
2. **Reveal.** After bidding closes, send the bid and salt. Anyone can recompute the hash and check it matches.

A commitment must be:
- **Hiding:** the commitment reveals nothing about the bid.
- **Binding:** you cannot later open it to a different bid.

The **salt** is a random secret. Without it, bids are guessable numbers, so anyone could hash 1 ETH, 1.1 ETH and so on until one matched.

The weakness of commit-reveal is that bidders can **refuse to reveal**, for example after seeing they would lose. Deposits exist to discourage that. The ZeroAuction paper (in `07-papers.md`) lists the costs of deposits.

**In SealBid:** commit-reveal with a 32-byte random salt from the browser. A fixed deposit that bidders lose if they never reveal.

## Glossary

| Term | Meaning |
|---|---|
| ABI | The description of a contract's functions, events and errors, used to encode calls |
| Address | A 20-byte account identifier |
| Attestor | A validator that checks a proposed block (Conthereum's term) |
| Block explorer | A website showing all transactions, such as Etherscan |
| Commitment | A hash that fixes a value without revealing it |
| Custom error | A named reason for a revert |
| EOA | An externally owned account, controlled by a private key |
| Event | A log entry stored with a transaction, readable by apps |
| EVM | The Ethereum Virtual Machine, which runs contracts |
| Gas | The unit of computation cost |
| Mempool | Pending transactions waiting to be included in a block |
| Nonce | A per-sender counter that prevents replaying transactions |
| Precompile | A built-in contract at a fixed address, such as SHA-256 |
| Proposer | The validator that builds a block in a slot |
| Revert | Undoing every change made by a failed call |
| RPC | The interface apps use to talk to an Ethereum node |
| Salt | A random secret mixed into a commitment so it cannot be guessed |
| Testnet | A test network with free ETH, such as Sepolia |
| Validator | A node that stakes ETH to propose and attest blocks |
