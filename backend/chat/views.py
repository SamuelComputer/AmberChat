from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.parsers import MultiPartParser, FormParser
import os
from django.conf import settings
from django.core.files.storage import default_storage
from django.db.models import Q
from .models import Message
from django.contrib.auth import get_user_model

User = get_user_model()

class FileUploadView(APIView):
    """
    Handles general file uploads for chat (images, videos, files).
    """
    parser_classes = (MultiPartParser, FormParser)

    def post(self, request, *args, **kwargs):
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({"error": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST)
        
        # Save to media/chat_uploads/
        path = default_storage.save(os.path.join('chat_uploads', file_obj.name), file_obj)
        file_url = request.build_absolute_uri(settings.MEDIA_URL + path)
        
        return Response({
            "file_url": file_url,
            "file_name": file_obj.name,
            "file_type": file_obj.content_type
        }, status=status.HTTP_201_CREATED)

class MessageListView(APIView):
    """
    Fetches message history.
    Usage:
    - /api/chat/messages/ (Global chat)
    - /api/chat/messages/?with=username (DM with username)
    - /api/chat/messages/?me=myname&with=username (DM between me and username)
    """
    def get(self, request):
        me_name = request.query_params.get('me')
        with_name = request.query_params.get('with')

        if with_name:
            # DM history
            try:
                # If 'me' is not provided, we might have issues identifying 'me' 
                # but for this simplified version, we'll assume me_name is provided by frontend
                if not me_name:
                    return Response({"error": "Me parameter required for DMs"}, status=status.HTTP_400_BAD_REQUEST)
                
                messages = Message.objects.filter(
                    (Q(sender__username=me_name) & Q(recipient__username=with_name)) |
                    (Q(sender__username=with_name) & Q(recipient__username=me_name))
                )
            except Exception as e:
                return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        else:
            # Global chat history (recipient is null)
            messages = Message.objects.filter(recipient__isnull=True)

        return Response([{
            "id": msg.id,
            "user": msg.sender.username,
            "user_avatar": msg.sender.avatar.url if msg.sender.avatar else None,
            "message": msg.content,
            "message_type": msg.message_type,
            "file_url": msg.file_url,
            "file_name": msg.file_name,
            "reactions": msg.reactions,
            "timestamp": msg.timestamp
        } for msg in messages])
