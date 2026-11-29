---
title: "Nested Learning: The Illusion of Deep Learning Architecture"
date: 2026-11-25T10:00:00+08:00
draft: false
tags: ["Nested Learning", "持续学习", "长上下文", "优化器"]
categories: ["论文阅读"]
summary: ""
hideSummary: true
---

> **论文**：Nested Learning: The Illusion of Deep Learning Architectures  
> **作者**：Ali Behrouz、Meisam Razaviyayn、Peilin Zhong、Vahab Mirrokni  
> **发表**：NeurIPS 2025  
> **链接**：[arXiv:2512.24695](https://arxiv.org/abs/2512.24695)

## 总览

可能我比较偏爱这种揭示原理的文章吧，我感觉这篇文章绝对称得上是一篇非常非常值得多次阅读的文章。

也许我们都曾有过这样的经历，看到一个新的技术，觉得它好像似曾相识，这种对技术之间联系的直觉往往不能转化成具体的公式和代码。

然而，这篇文章是一个很好的将直觉转化为公式的文章，看完让我受益良多。

也许，万事万物，所有的一切，在隐空间里，都是统一的吧……？

## 前置知识

### Softmax Attention 与 Linear Attention

一个标准的 Transformer Block 包含两个核心组件：Attention（注意力层）和 MLP / FFN（前馈网络层）。

我们都知道，在 Transformer 中，一个词有三个词向量，分别是 q、k、v。在一个 softmax attention 过程中，主要有以下三个步骤（假设现在处理到了第 n 个词）：

1. 用第 n 个词的 q 向量，逐一点积 0～n-1 个词的 k 向量，得到一个“匹配度”；
2. 将算出的原始分数过一遍 softmax；
3. 最后，按百分比把内容（v）吸取过来。可以发现，匹配度越高，v 就会越类似。

然而，不难看出，这样的做法有一个明显的问题，那就是上下文的长度。当 n 达到一个很大的值时，为了不让模型遗忘掉前面的内容，我们必须把前面 0～n-1 个词的 k、v 全部存在 cache 里，这肯定是不行的。

不妨想一想人类是怎么阅读文章的：在阅读文章时，你一定不会记得上文所说过的所有文字，而是会大致形成一个记忆。在 softmax attention 中，我们需要一个上文的总和；如果我们不用 softmax，是不是就可以不用存 KV cache 了呢？这就是 linear attention 的思想：每读到一个词，直接把它的标签 k 和内容 v 乘在一起（$v \times k^\top$），获取到这个词的信息，并且将它“压缩”成一个向量。之后，将它加回到“记忆”上：`M_新 = M_旧 + 新词信息`。写完之后，这个词就可以扔掉了！

Nested Learning（嵌套学习）在这里认为，往这个记忆 M 上不断涂写新信息的过程，在数学上和训练一个小神经网络（做梯度下降）是一样的。

也就是说，Attention 本质上就是在你读文章的过程中，现场实时训练一个迷你记忆模型 M。（相信你看完文章会更加理解这里）

以上就是 attention 的一个简单介绍。其实，attention 起到的是一个整合上下文信息的作用。

接下来，经过 attention 的句子已经拥有了上下文的信息，接下来就是过 MLP 了。

归一化完的向量为 $h_t$，那么 MLP 的公式可以表示为：

$$
\Delta x_t^{\text{mlp}} = W_{\text{down}} \, \sigma(W_{\text{up}} h_t) \in \mathbb{R}^d
$$

将 $W_{\text{up}}$ 看成行向量、$W_{\text{down}}$ 看成列向量，则可以表示为：

$$
\Delta x_t^{\mathrm{mlp}} = \sum_{j=1}^{d_{\mathrm{ff}}} \sigma(m_j^\top h_t) c_j
$$

这也和 Nested Learning 的思想非常类似了：在数学结构上，MLP 百分之百就是一个把 Key（$m_j$）和 Value（$c_j$）硬编码在权重矩阵里的 Attention。

## 第 1 节：Nested Learning 的核心观点

嵌套学习（Nested Learning, NL）。

过去几十年里，深度学习社区习惯把模型架构（Architecture）与优化算法（Optimizer）割裂看待，并认为现代架构（Transformer、SSM/线性 RNN、MLP 混合架构等）是由形态各异的异构模块拼接而成的。

然而在 NL 视角下，所谓的“深度学习架构多样性”其实是一种观察维度缺失带来的幻觉（Illusion）。作者认为：

1. **万物皆为关联记忆（Associative Memory）**：无论是神经网络中的线性层、注意力机制、现代 RNN 状态，还是训练它们所用的反向传播、SGD 动量、Adam、Muon 等优化器，本质上都是在各自的数据流（Context Flow，可以是 token 序列，也可以是梯度序列）上求解一个压缩键值映射的内部优化问题。
2. **统一结构与多时间尺度更新**：如果引入“更新频率（Update Frequency）”这一新维度，一个完整的机器学习系统（架构 + 优化器，统称为 Neural Learning Module）其实是由高度统一的组件（线性层或 MLP）组成的多层级嵌套/并行优化系统，唯一的区别在于各组件所处的时间尺度（更新频率）、内部目标函数和层级间的知识传递方式。

## 第 6 节：重新理解“记忆”

基于以上的一些内容，作者给出了几个看起来非常颠覆，但其实仔细一想非常合理的观点。

1. 过去的“记忆”，无论是 agent，还是大模型，都是将 memory 作为一个外挂的模块。无论是长短期记忆体系、memory 等等，都是将 memory 作为输入去外挂给模型。作者则认为，**记忆不是一个单独的零件，模型真正的“参数量”比我们以为的大得多**。记忆就是权重本身，只要权重变化，记忆就产生了变化。平时大家说“这是一个 7B（70 亿参数）模型”，只数了预训练的慢权重。但作者指出：优化器里的动量矩阵（存着损失地形知识）、RNN 读句子时实时变化的快权重，这些其实都是模型的权重。把它们算上，一个工作中的模型真正的参数量远超所谓慢权重的数字。

## 参考资料

- [论文](https://arxiv.org/abs/2512.24695)
