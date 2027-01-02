# Test data: what it is and where it comes from

No paper here belongs to a real customer. Most are made by code in this repository.

| Folder | What | Made with |
|---|---|---|
| [`data`](data/README.md) | 120 sets of order, delivery note and bill, and single papers, as PDFs and worn photos | own code, plus the public sets below |
| [`data_general`](data_general/README.md) | six kinds of forms, such as leave requests and rental agreements | own code |
| `data_tricks` | papers with printed text that tries to steer the AI | own code, described in [`data_general`](data_general/README.md) |
| [`data_judge`](data_judge/README.md) | pictures of products for yes or no questions | public set below |
| [`data_proof`](data_proof/README.md) | papers that are drawn worn, folded or covered | own code |
| `data_pages` | long papers of 3 to 15 pages | own code, described in [`data_proof`](data_proof/README.md) |
| `data_wrong` | sets where a paper is missing, doubled or of the wrong kind | own code, described in [`data_proof`](data_proof/README.md) |

## Public sets and their licences

| Set | Licence | Used in |
|---|---|---|
| CORD receipts (Park et al., 2019), version [cord-v2-line-items](https://huggingface.co/datasets/TextLayerAI/cord-v2-line-items) | CC BY 4.0 | `data` and the receipt tests. The pictures are not in this repository |
| [Tern_Business_Documents](https://huggingface.co/datasets/Azzindani/Tern_Business_Documents) | CC0 1.0 | `data`. Downloaded by its build script |
| three-way-matching-dataset | MIT, as stated on its page | the order test (papers are not stored here) |
| VisA (Zou et al., ECCV 2022, Amazon), [spot-diff](https://github.com/amazon-science/spot-diff) | CC BY 4.0 | `data_judge` |
| Caveat, a handwriting font | SIL OFL 1.1 | signatures and notes |

The details, with what was changed, are in the README of each folder.
