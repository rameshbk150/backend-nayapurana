import * as Conversation
  from "../models/conversation.model.js";

import * as Message
  from "../models/message.model.js";

import {
  conversationIdSchema,
  messageQuerySchema
} from "../validations/chat.validation.js";

import {
  createSocketTicket
} from "../services/chat.service.js";

import {
  notifyChatUsers
} from "../config/socket.js";

import ApiError from "../utils/ApiError.js";


function getConversationId(req) {
  const result = conversationIdSchema.safeParse(
    req.params.id
  );

  if (!result.success) {
    throw new ApiError(
      400,
      "Invalid conversation ID."
    );
  }

  return result.data;
}


export async function startConversation(
  req,
  res,
  next
) {
  try {
    const conversation =
      await Conversation.createConversation(
        req.validatedBody.product_id,
        req.user.id
      );

    notifyChatUsers([conversation.buyer_id, conversation.seller_user_id]);

    res.status(200).json({
      success: true,
      conversation
    });

  } catch (error) {
    next(error);
  }
}


export async function getConversations(
  req,
  res,
  next
) {
  try {
    const conversations =
      await Conversation.getUserConversations(
        req.user.id
      );

    res.json({
      success: true,
      conversations
    });

  } catch (error) {
    next(error);
  }
}


export async function getConversation(
  req,
  res,
  next
) {
  try {
    const conversation =
      await Conversation.findConversationForUser(
        getConversationId(req),
        req.user.id
      );

    if (!conversation) {
      throw new ApiError(
        404,
        "Conversation not found."
      );
    }

    res.json({
      success: true,
      conversation
    });

  } catch (error) {
    next(error);
  }
}


export async function getMessages(
  req,
  res,
  next
) {
  try {
    const query = messageQuerySchema.safeParse(
      req.query
    );

    if (!query.success) {
      throw new ApiError(
        400,
        "Invalid message query."
      );
    }

    const messages =
      await Message.getConversationMessages(
        getConversationId(req),
        req.user.id,
        query.data
      );

    res.json({
      success: true,
      messages
    });

  } catch (error) {
    next(error);
  }
}


export async function sendMessage(
  req,
  res,
  next
) {
  try {
    const result = await Message.createMessage(
      getConversationId(req),
      req.user.id,
      req.validatedBody
    );

    notifyChatUsers(result.participantIds);

    res.status(201).json({
      success: true,
      message: result.message
    });

  } catch (error) {
    next(error);
  }
}


export async function markAsRead(
  req,
  res,
  next
) {
  try {
    const result =
      await Message.markMessagesAsRead(
        getConversationId(req),
        req.user.id,
        req.validatedBody.message_id
      );

    notifyChatUsers(result.participantIds);

    res.json({
      success: true
    });

  } catch (error) {
    next(error);
  }
}


export async function getUnreadCount(
  req,
  res,
  next
) {
  try {
    const unreadCount =
      await Conversation.getUnreadCount(
        req.user.id
      );

    res.json({
      success: true,
      unreadCount
    });

  } catch (error) {
    next(error);
  }
}


export function getSocketTicket(
  req,
  res,
  next
) {
  try {
    const ticket = createSocketTicket(
      req.user.id
    );

    res.json({
      success: true,
      ticket
    });

  } catch (error) {
    next(error);
  }
}
