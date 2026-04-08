from django.urls import path
from .views import FileUploadView, MessageListView

urlpatterns = [
    path('upload/', FileUploadView.as_view(), name='file-upload'),
    path('messages/', MessageListView.as_view(), name='message-list'),
]
