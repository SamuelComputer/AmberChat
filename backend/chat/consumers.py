import json
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from .models import Message

User = get_user_model()

class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room_group_name = 'amber_chat_global'
        self.username = None
        
        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name
        )
        await self.accept()

    async def disconnect(self, close_code):
        if self.username:
            await self.update_user_status(self.username, False)
            await self.broadcast_user_list()
            
        await self.channel_layer.group_discard(
            self.room_group_name,
            self.channel_name
        )

    async def receive(self, text_data):
        text_data_json = json.loads(text_data)
        action = text_data_json.get('action')

        if action == 'user_status':
            self.username = text_data_json.get('username')
            if self.username:
                # Add to personal group for direct messages
                await self.channel_layer.group_add(
                    f"user_{self.username}",
                    self.channel_name
                )
                await self.update_user_status(self.username, True)
                await self.broadcast_user_list()
        elif action == 'typing_status':
            target_user = text_data_json.get('target_user')
            if target_user:
                await self.channel_layer.group_send(
                    f"user_{target_user}",
                    {'type': 'typing_status_update', 'data': text_data_json}
                )
            else:
                await self.channel_layer.group_send(
                    self.room_group_name,
                    {'type': 'typing_status_update', 'data': text_data_json}
                )
        elif action == 'webrtc_signal':
            await self.channel_layer.group_send(
                self.room_group_name,
                {'type': 'webrtc_signal', 'data': text_data_json}
            )
        elif action == 'chat_message':
            target_user = text_data_json.get('target_user')
            
            # Save message to DB and get the ID
            msg_id = await self.save_message(text_data_json)
            text_data_json['id'] = msg_id
            text_data_json['reactions'] = {}

            if target_user:
                await self.channel_layer.group_send(
                    f"user_{target_user}",
                    {'type': 'chat_message', 'data': text_data_json}
                )
                if target_user != self.username:
                    await self.channel_layer.group_send(
                        f"user_{self.username}",
                        {'type': 'chat_message', 'data': text_data_json}
                    )
            else:
                await self.channel_layer.group_send(
                    self.room_group_name,
                    {'type': 'chat_message', 'data': text_data_json}
                )
        elif action == 'message_reaction':
            msg_id = text_data_json.get('message_id')
            emoji = text_data_json.get('emoji')
            username = text_data_json.get('username')
            
            if msg_id and emoji and username:
                new_reactions = await self.update_message_reaction(msg_id, emoji, username)
                
                # Broadcast reaction update
                reaction_data = {
                    'action': 'reaction_update',
                    'message_id': msg_id,
                    'reactions': new_reactions
                }
                
                target_user = text_data_json.get('target_user')
                if target_user:
                    await self.channel_layer.group_send(f"user_{target_user}", {'type': 'generic_broadcast', 'data': reaction_data})
                    if target_user != self.username:
                        await self.channel_layer.group_send(f"user_{self.username}", {'type': 'generic_broadcast', 'data': reaction_data})
                else:
                    await self.channel_layer.group_send(self.room_group_name, {'type': 'generic_broadcast', 'data': reaction_data})

    async def broadcast_user_list(self):
        online_users = await self.get_online_users()
        await self.channel_layer.group_send(
            self.room_group_name,
            {'type': 'user_list_update', 'users': online_users}
        )

    async def user_list_update(self, event):
        await self.send(text_data=json.dumps({'action': 'user_list', 'users': event['users']}))

    async def typing_status_update(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def webrtc_signal(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def chat_message(self, event):
        await self.send(text_data=json.dumps(event['data']))

    async def generic_broadcast(self, event):
        await self.send(text_data=json.dumps(event['data']))

    @database_sync_to_async
    def update_user_status(self, username, is_online):
        User.objects.filter(username=username).update(is_online=is_online)

    @database_sync_to_async
    def get_online_users(self):
        users = User.objects.filter(is_online=True)
        return [{"username": u.username, "avatar": u.avatar.url if u.avatar else None} for u in users]

    @database_sync_to_async
    def save_message(self, data):
        sender_name = data.get('user')
        recipient_name = data.get('target_user')
        content = data.get('message', '')
        msg_type = data.get('message_type', 'text')
        file_url = data.get('file_url') or data.get('message') if msg_type != 'text' else None
        file_name = data.get('file_name')

        try:
            sender = User.objects.get(username=sender_name)
            recipient = User.objects.get(username=recipient_name) if recipient_name else None
            msg = Message.objects.create(
                sender=sender, recipient=recipient, content=content,
                message_type=msg_type, file_url=file_url, file_name=file_name
            )
            return msg.id
        except Exception as e:
            print(f"Error saving message: {e}")
            return None

    @database_sync_to_async
    def update_message_reaction(self, msg_id, emoji, username):
        try:
            msg = Message.objects.get(id=msg_id)
            reactions = msg.reactions or {}
            
            if emoji not in reactions:
                reactions[emoji] = []
            
            if username in reactions[emoji]:
                reactions[emoji].remove(username)
                if not reactions[emoji]:
                    del reactions[emoji]
            else:
                reactions[emoji].append(username)
            
            msg.reactions = reactions
            msg.save()
            return reactions
        except Exception as e:
            print(f"Error updating reaction: {e}")
            return {}
