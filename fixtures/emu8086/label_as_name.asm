; "label" is also a free name
org 100h
label: nop
mov ax, offset label
jmp label
x db 1
